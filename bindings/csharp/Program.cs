using System;

try
{
    if (args.Length > 0 && args[0] == "--json")
    {
        var request = System.Text.Json.JsonSerializer.Deserialize<System.Text.Json.JsonElement>(Console.In.ReadToEnd());
        Console.WriteLine(System.Text.Json.JsonSerializer.Serialize(await Mino.RenderBoardAsync(".", request)));
        return;
    }
    int bonus = args.Length > 0 ? int.Parse(args[0]) : 6;
    int damage = args.Length > 1 ? int.Parse(args[1]) : 2;
    int max = 3 + bonus;
    var files = await Mino.RenderBoardAsync(".", new
    {
        mode = "standard",
        @out = "dist/csharp",
        cards = new object[]
        {
            new { id = "CORE_ULD_723", attack = 1 + bonus, health = 1 + bonus, shield = true },
            new { id = "RLK_223", attack = max, health = max - damage, maxHealth = max, gold = true },
            new { id = "CORE_ULD_723", attack = 1 + bonus, health = 1, reborn = false }
        }
    });
    Console.WriteLine($"{files.Png} {files.Html}");
}
catch (Exception error)
{
    Console.Error.WriteLine(error.Message);
    Environment.ExitCode = 1;
}
