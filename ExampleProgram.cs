using System;
using System.Threading.Tasks;
using UuidAuthSystem;

class ExampleProgram
{
    static async Task Main()
    {
        Console.WriteLine("Checking System UUID authorization...");
        var result = await UuidAuth.VerifyAsync();

        if (!result.Authorized)
        {
            Console.ForegroundColor = ConsoleColor.Red;
            Console.WriteLine($"[DENIED] {result.Message}");
            Console.ResetColor();
            Console.WriteLine($"Your System UUID: {result.SystemUuid}");
            Environment.Exit(1);
        }

        Console.ForegroundColor = ConsoleColor.Green;
        Console.WriteLine($"[AUTHORIZED] Welcome, {result.UserName}!");
        Console.ResetColor();

        // Your protected application logic starts here
        Console.WriteLine("Running protected application...");
    }
}
