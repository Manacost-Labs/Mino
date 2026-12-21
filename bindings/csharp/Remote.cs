using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using SkiaSharp;

public static partial class Mino
{
    static readonly HttpClient Client = new() { Timeout = TimeSpan.FromSeconds(30), MaxResponseContentBufferSize = 32 << 20 };

    static async Task<string> Fetch(string path, string url, bool catalog = false)
    {
        if (File.Exists(path) && (!catalog || DateTime.UtcNow - File.GetLastWriteTimeUtc(path) < TimeSpan.FromDays(1)))
            return path;
        byte[] raw;
        try { raw = await Client.GetByteArrayAsync(url); }
        catch (Exception ex) when (File.Exists(path) && ex is HttpRequestException or TaskCanceledException) { return path; }
        if (catalog) { using var check = JsonDocument.Parse(raw); }
        else { using var check = SKBitmap.Decode(raw) ?? throw new InvalidDataException(url); }
        string temp = path + "." + Guid.NewGuid();
        try { await File.WriteAllBytesAsync(temp, raw); File.Move(temp, path, true); }
        finally { File.Delete(temp); }
        return path;
    }

    static async Task LookupAsync(string pack, string cache, JsonNode data, JsonArray cards)
    {
        var missing = new HashSet<string>();
        foreach (var spec in cards)
        {
            string id = spec?["id"]?.GetValue<string>() ?? "";
            if (!Regex.IsMatch(id, @"\A[A-Za-z0-9_]{1,128}\z")) throw new ArgumentException("Invalid card ID");
            if (data["catalog"]![id] == null) missing.Add(id);
        }
        if (missing.Count == 0) return;
        Directory.CreateDirectory(cache);
        var cfg = JsonNode.Parse(await File.ReadAllTextAsync(Path.Combine(pack, "remote.json")))!;
        string file = await Fetch(Path.Combine(cache, "cards.json"), cfg["catalog"]!.ToString(), true);
        using var records = JsonDocument.Parse(await File.ReadAllBytesAsync(file));
        foreach (var item in records.RootElement.EnumerateArray())
        {
            string id = item.GetProperty("id").GetString()!;
            if (!missing.Remove(id)) continue;
            var r = JsonNode.Parse(item.GetRawText())!;
            bool gold = r["battlegroundsNormalDbfId"] != null;
            string kind = r["set"]?.ToString() == "BATTLEGROUNDS" ? "bgs" : "render";
            string suffix = gold ? "_triple" : "";
            string url = $"{cfg["images"]}/{kind}/latest/ruRU/512x/{id}{suffix}.png";
            string full = await Fetch(Path.Combine(cache, id + ".png"), url);
            using var png = SKBitmap.Decode(full) ?? throw new InvalidDataException(full);
            string name = r["name"]?.ToString() ?? id;
            var card = new JsonObject { ["id"]=id, ["name"]=name, ["cardAlt"]=name,
                ["full"]=full, ["cardWidth"]=png.Width, ["cardHeight"]=png.Height };
            if (r["type"]?.ToString() == "MINION" && r["attack"] != null && r["health"] != null)
            {
                card["art"] = await Fetch(Path.Combine(cache, id + ".webp"), $"{cfg["images"]}/512x/{id}.webp");
                long a = r["attack"]!.GetValue<long>(), h = r["health"]!.GetValue<long>();
                card["stats"] = new JsonArray(a, h);
                card["baseStats"] = new JsonArray(a, h);
                card["cardAlt"] = $"{name}. Базовые характеристики {a} / {h}.";
                var flags = new HashSet<string>();
                if (gold) flags.Add("gold");
                if (r["elite"]?.GetValue<bool>() == true || r["rarity"]?.ToString() == "LEGENDARY") flags.Add("legendary");
                foreach (var tag in r["mechanics"]?.AsArray() ?? new JsonArray())
                    if (cfg["keywords"]![tag!.ToString()] is JsonNode flag) flags.Add(flag.ToString());
                if (flags.Contains("death")) flags.Remove("poison");
                if (flags.Contains("death") || flags.Contains("poison")) flags.Remove("trigger");
                card["effects"] = JsonSerializer.SerializeToNode(flags);
            }
            data["catalog"]![id] = card;
            if (missing.Count == 0) break;
        }
        if (missing.Count > 0) throw new ArgumentException("Unknown card: " + string.Join(", ", missing));
    }

    static void DrawRemote(SKCanvas canvas, string pack, string file, bool gold, bool plain)
    {
        using var art = SKImage.FromEncodedData(file) ?? throw new InvalidDataException(file);
        var sampling = new SKSamplingOptions(SKFilterMode.Linear);
        if (plain)
        {
            float z = Math.Min(600f / art.Width, 700f / art.Height);
            float w = art.Width*z, h = art.Height*z;
            canvas.DrawImage(art, SKRect.Create((600-w)/2, (700-h)/2, w, h), sampling);
            return;
        }
        string suffix = gold ? "-gold" : "";
        using var layer = Canvas(600, 700);
        using var pen = new SKCanvas(layer);
        float zoom = Math.Max(350f / art.Width, 470f / art.Height);
        var src = SKRect.Create((art.Width-350/zoom)*.5f, (art.Height-470/zoom)*.46f, 350/zoom, 470/zoom);
        pen.DrawImage(art, src, SKRect.Create(125, 90, 350, 470), sampling);
        using var mask = Load(pack, "mask"+suffix);
        using var paint = new SKPaint { BlendMode = SKBlendMode.DstIn };
        pen.DrawBitmap(mask, 0, 0, paint);
        using var frame = Load(pack, "frame"+suffix);
        pen.DrawBitmap(frame, 0, 0);
        canvas.DrawBitmap(layer, 0, 0);
    }
}
