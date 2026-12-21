using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Threading.Tasks;
using SkiaSharp;

public record BoardFiles(string? Png = null, string? Html = null, string? Zip = null);

public static partial class Mino
{
    static SKBitmap Canvas(int width, int height)
    {
        var bitmap = new SKBitmap(width, height);
        bitmap.Erase(SKColors.Transparent);
        return bitmap;
    }

    static SKBitmap Load(string pack, string name) =>
        SKBitmap.Decode(Path.Combine(pack, name + ".png")) ?? throw new InvalidDataException(name);

    static byte[] Png(SKBitmap bitmap)
    {
        using var encoded = bitmap.Encode(SKEncodedImageFormat.Png, 100);
        return encoded.ToArray();
    }

    static void DrawNumber(SKCanvas canvas, string pack, long value, string color, int x, int y)
    {
        long n = (value + 50) / 100;
        string text = value < 1000 ? value.ToString() : (n / 10) + (n % 10 == 0 ? "" : "," + n % 10) + "k";
        var glyphs = new List<SKBitmap>();
        try
        {
            foreach (char c in text) glyphs.Add(Load(pack, $"{color}-{c}"));
            int width = 7 + glyphs.Sum(g => g.Width - 7);
            using var label = Canvas(width, 84);
            using var pen = new SKCanvas(label);
            int dx = 0;
            foreach (var glyph in glyphs)
            {
                pen.DrawBitmap(glyph, dx, (84 - glyph.Height) / 2);
                dx += glyph.Width - 7;
            }
            int w = Math.Min(width, 196);
            using var image = SKImage.FromBitmap(label);
            canvas.DrawImage(image, SKRect.Create(x - w / 2, y - 42, w, 84), new SKSamplingOptions(SKFilterMode.Linear));
        }
        finally { foreach (var glyph in glyphs) glyph.Dispose(); }
    }

    static SKBitmap Trim(SKBitmap row)
    {
        int left = row.Width, top = row.Height, right = 0, bottom = 0;
        var pixels = row.Pixels;
        for (int i = 0; i < pixels.Length; i++)
        {
            if (pixels[i].Alpha == 0) continue;
            int x = i % row.Width, y = i / row.Width;
            left = Math.Min(left, x); top = Math.Min(top, y);
            right = Math.Max(right, x); bottom = Math.Max(bottom, y);
        }
        var bounds = new SKRectI(Math.Max(0, left - 20), Math.Max(0, top - 20),
            Math.Min(row.Width, right + 21), Math.Min(row.Height, bottom + 21));
        var result = new SKBitmap();
        if (!row.ExtractSubset(result, bounds)) throw new InvalidDataException("Empty row");
        return result;
    }

    static string[] Names(JsonNode node) => node.AsArray().Select(v => v!.GetValue<string>()).ToArray();

    static string DrawCard(SKCanvas canvas, string pack, JsonNode data, JsonNode card, JsonNode spec)
    {
        string id = card["id"]!.GetValue<string>();
        if (card["full"] != null && card["art"] == null)
        {
            DrawRemote(canvas, pack, card["full"]!.ToString(), false, true);
            return card["name"]!.ToString();
        }
        var stats = spec["stats"] ?? card["stats"]!;
        if (stats.AsArray().Count != 2) throw new ArgumentException("Expected two stats");
        long a = (spec["attack"] ?? stats[0])!.GetValue<long>();
        long h = (spec["health"] ?? stats[1])!.GetValue<long>();
        long? max = (spec["maxHealth"] ?? card["maxHealth"])?.GetValue<long>();
        const long limit = 9007199254740991;
        if (a < 0 || h < 0 || a > limit || h > limit || max < h || max > limit)
            throw new ArgumentException("Invalid attack, health or maxHealth");
        var layers = Names(data["layers"]!);
        var allowed = new HashSet<string>(layers) { "gold", "taunt" };
        var effects = new HashSet<string>(Names(spec["effects"] ?? card["effects"]!));
        if (!effects.IsSubsetOf(allowed)) throw new ArgumentException("Unknown effect");
        foreach (var (key, value) in spec.AsObject())
        {
            if (allowed.Contains(key))
            {
                if (value!.GetValue<bool>()) effects.Add(key);
                else effects.Remove(key);
            }
            else if (spec["baseStats"] == null && key is not ("id" or "stats" or "effects" or "attack" or "health" or "maxHealth"))
                throw new ArgumentException($"Unknown property: {key}");
        }
        if (effects.Count(k => k is "trigger" or "death" or "poison") > 1)
            throw new ArgumentException("Choose one bottom icon");
        foreach (var name in new[] { "taunt", id }.Concat(layers))
        {
            if (name != id && !effects.Contains(name)) continue;
            bool gold = effects.Contains("gold") && (name == id || name is "taunt" or "legendary");
            if (name == id && card["art"] != null)
            {
                DrawRemote(canvas, pack, card["art"]!.ToString(), gold, false);
                continue;
            }
            using var layer = Load(pack, name + (gold ? "-gold" : ""));
            canvas.DrawBitmap(layer, 0, 0);
        }
        for (int i = 0; i < 2; i++)
        {
            long value = i == 0 ? a : h;
            long normal = card["baseStats"]![i]!.GetValue<long>();
            string color = i == 1 && value < (max ?? normal) ? "hit" : value > normal ? "buff" : "normal";
            var center = data["centers"]![i]!;
            DrawNumber(canvas, pack, value, color, center[0]!.GetValue<int>(), center[1]!.GetValue<int>());
        }
        return $"{card["name"]}, атака {a}, здоровье {h}";
    }

    public static async Task<BoardFiles> RenderBoardAsync(string root, object board)
    {
        var options = new JsonSerializerOptions(JsonSerializerDefaults.Web);
        var request = JsonSerializer.SerializeToNode(board, options)!;
        string mode = request["mode"]?.GetValue<string>() ?? "battlegrounds";
        string output = Path.GetFullPath(request["out"]?.GetValue<string>() ?? "dist");
        string cache = request["cache"]?.GetValue<string>() ?? Path.Combine(root, "build", "cache");
        string pack = request["cache"] != null && File.Exists(Path.Combine(cache, "portable", "manifest.json"))
            ? Path.Combine(cache, "portable") : Path.Combine(root, "assets", "portable");
        bool wp = request["wordpress"]?.GetValue<bool>() ?? false;
        string PathOf(string name) => Path.Combine(pack, name);
        var data = JsonNode.Parse(await File.ReadAllTextAsync(PathOf("manifest.json")))!;
        string title = data["titles"]![mode]?.GetValue<string>() ?? throw new ArgumentException("Unknown mode");
        var preset = data["boards"]![mode]!.AsArray();
        var cards = request["cards"]?.AsArray() ?? preset;
        if (cards.Count is < 1 or > 7) throw new ArgumentException("Expected 1–7 minions");
        await LookupAsync(pack, Path.Combine(cache, "remote"), data, cards);
        var entries = new List<Dictionary<string, object>>();
        var files = new Dictionary<string, byte[]>();
        using var row = Canvas(600 + 526 * (cards.Count - 1), 700);
        using var lineup = new SKCanvas(row);
        for (int i = 0; i < cards.Count; i++)
        {
            var spec = cards[i]!;
            var id = spec["id"]!.GetValue<string>();
            var info = data["catalog"]![id] ?? throw new ArgumentException($"Unknown minion: {id}");
            var card = preset.FirstOrDefault(c => c!["id"]!.GetValue<string>() == id) ?? info;
            using var image = Canvas(600, 700);
            using var canvas = new SKCanvas(image);
            var entry = new Dictionary<string, object> { ["label"] = DrawCard(canvas, pack, data, card, spec) };
            foreach (string key in new[] { "cardAlt", "cardWidth", "cardHeight" }) entry[key] = info[key]!;
            lineup.DrawBitmap(image, 526 * i, 0);
            var full = await File.ReadAllBytesAsync(info["full"]?.ToString() ?? PathOf(id + "-card.png"));
            if (wp)
            {
                entry["id"] = i.ToString();
                files[$"assets/cards/{i}-portrait.png"] = Png(image);
                files[$"assets/cards/{i}.png"] = full;
            }
            else
            {
                entry["portrait"] = "data:image/png;base64," + Convert.ToBase64String(Png(image));
                entry["card"] = "data:image/png;base64," + Convert.ToBase64String(full);
            }
            entries.Add(entry);
        }
        Directory.CreateDirectory(output);
        using var cropped = Trim(row);
        string payload = JsonSerializer.Serialize(entries);
        if (wp)
        {
            const string slug = "manacost-bg-board";
            string path = Path.Combine(output, slug + ".zip");
            files["assets/lineup-portrait.png"] = Png(cropped);
            files["assets/board-data.json"] = System.Text.Encoding.UTF8.GetBytes(payload);
            foreach (string name in new[] { "board.css", "board.js" })
                files["assets/" + name] = await File.ReadAllBytesAsync(PathOf(name));
            string php = (await File.ReadAllTextAsync(PathOf("plugin.php"))).Replace("Существа Полей сражений", title);
            files[slug + ".php"] = System.Text.Encoding.UTF8.GetBytes(php);
            using var stream = File.Create(path);
            using var archive = new ZipArchive(stream, ZipArchiveMode.Create);
            foreach (var (name, bytes) in files)
            {
                using var file = archive.CreateEntry(slug + "/" + name, CompressionLevel.NoCompression).Open();
                await file.WriteAsync(bytes);
            }
            return new BoardFiles(Zip: path);
        }
        string prefix = mode == "battlegrounds" && cards.Count == 7 ? "battlegrounds-seven" : mode;
        string png = Path.Combine(output, prefix + "-minions.png"), html = Path.Combine(output, mode + "-hover.html");
        await File.WriteAllBytesAsync(png, Png(cropped));
        var page = await File.ReadAllTextAsync(PathOf("index.html"));
        await File.WriteAllTextAsync(html, page.Replace("__TITLE__", title).Replace("__ASSETS__", payload));
        return new BoardFiles(png, html);
    }
}
