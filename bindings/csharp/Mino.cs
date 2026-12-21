using System;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;

public record BoardFiles(string? Png, string? Html, string? Zip);

public static class Mino
{
    public static async Task<BoardFiles> RenderBoardAsync(string root, object board)
    {
        var options = new JsonSerializerOptions(JsonSerializerDefaults.Web);
        var input = JsonSerializer.Serialize(board, options);
        var start = new ProcessStartInfo("node")
        {
            ArgumentList = { Path.Combine(root, "bindings", "render.mjs") },
            UseShellExecute = false, RedirectStandardInput = true,
            RedirectStandardOutput = true, RedirectStandardError = true,
            StandardInputEncoding = new UTF8Encoding(false),
            StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8
        };
        using var process = Process.Start(start) ?? throw new InvalidOperationException("Cannot start Node.js");
        var output = process.StandardOutput.ReadToEndAsync();
        var error = process.StandardError.ReadToEndAsync();
        await process.StandardInput.WriteAsync(input);
        process.StandardInput.Close();
        await process.WaitForExitAsync();
        if (process.ExitCode != 0) throw new InvalidOperationException((await error).Trim());
        return JsonSerializer.Deserialize<BoardFiles>(await output, options)
            ?? throw new InvalidDataException("Empty Mino response");
    }
}
