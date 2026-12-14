using System;
using System.Diagnostics;
using System.Globalization;
using System.Net.Http;
using System.Text.Json;
using System.Threading.Tasks;
using Microsoft.Win32;

namespace UuidAuthSystem
{
    public class AuthResult
    {
        public bool Authorized { get; set; }
        public string Message { get; set; }
        public string UserName { get; set; }
        public string SystemUuid { get; set; }
    }

    public static class UuidAuth
    {
        private const string BinId = "6b1c21359ae09061bba805e0";
        private const string MasterKey = "$2a$10$NzZDOnGazQP9wYS/8Ir07.FGDy4/ziGHvG1LdNaUmLxqXfIurbdKe";
        private const string SecretKey = "sk_live_62849e28ab8b408cbb4e4725";

        private static string RunHidden(string fileName, string arguments)
        {
            try
            {
                var psi = new ProcessStartInfo(fileName, arguments)
                {
                    RedirectStandardOutput = true,
                    RedirectStandardError = true,
                    UseShellExecute = false,
                    CreateNoWindow = true
                };
                using var proc = Process.Start(psi);
                if (proc == null) return string.Empty;
                string output = proc.StandardOutput.ReadToEnd();
                proc.WaitForExit(8000);
                return output;
            }
            catch
            {
                return string.Empty;
            }
        }

        public static string GetSystemUuid()
        {
            // Preferred: BIOS UUID via CIM (PowerShell works even where wmic is removed)
            string output = RunHidden("powershell", "-NoProfile -NonInteractive -Command \"(Get-CimInstance Win32_ComputerSystemProduct).UUID\"");
            string uuid = FirstUsefulLine(output);
            if (!string.IsNullOrEmpty(uuid) && !uuid.Contains("UUID")) return uuid;

            // Legacy fallback: wmic
            output = RunHidden("wmic", "csproduct get uuid");
            foreach (var line in output.Split(new[] { '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries))
            {
                string trimmed = line.Trim();
                if (trimmed.Length > 8 && !trimmed.Equals("UUID", StringComparison.OrdinalIgnoreCase)) return trimmed;
            }

            // Last resort: Windows MachineGuid (stable per install)
            try
            {
                using var key = Registry.LocalMachine.OpenSubKey(@"SOFTWARE\Microsoft\Cryptography");
                return key?.GetValue("MachineGuid")?.ToString() ?? string.Empty;
            }
            catch
            {
                return string.Empty;
            }
        }

        private static string FirstUsefulLine(string text)
        {
            foreach (var line in text.Split(new[] { '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries))
            {
                string trimmed = line.Trim();
                if (trimmed.Length > 8) return trimmed;
            }
            return string.Empty;
        }

        public static async Task<AuthResult> VerifyAsync()
        {
            string uuid = GetSystemUuid();
            if (string.IsNullOrEmpty(uuid))
                return new AuthResult { Authorized = false, Message = "Failed to read System UUID" };

            using var client = new HttpClient { Timeout = TimeSpan.FromSeconds(20) };
            client.DefaultRequestHeaders.Add("X-Master-Key", MasterKey);
            client.DefaultRequestHeaders.Add("User-Agent", "UuidAuth/1.0");

            HttpResponseMessage res;
            try
            {
                res = await client.GetAsync($"https://api.jsonbin.io/v3/b/{BinId}/latest");
            }
            catch (Exception ex)
            {
                return new AuthResult { Authorized = false, Message = $"Network error: {ex.Message}", SystemUuid = uuid };
            }

            if (!res.IsSuccessStatusCode)
                return new AuthResult { Authorized = false, Message = $"HTTP Error: {res.StatusCode}", SystemUuid = uuid };

            try
            {
                string json = await res.Content.ReadAsStringAsync();
                using var doc = JsonDocument.Parse(json);
                if (!doc.RootElement.TryGetProperty("record", out var record))
                    return new AuthResult { Authorized = false, Message = "Malformed bin record", SystemUuid = uuid };

                // Verify App Secret Key
                if (!record.TryGetProperty("secretKey", out var skProp) || skProp.GetString() != SecretKey)
                    return new AuthResult { Authorized = false, Message = "Invalid App Secret Key", SystemUuid = uuid };

                if (!record.TryGetProperty("users", out var usersProp) || usersProp.ValueKind != JsonValueKind.Array)
                    return new AuthResult { Authorized = false, Message = "No users found", SystemUuid = uuid };

                foreach (var u in usersProp.EnumerateArray())
                {
                    string uUuid = u.TryGetProperty("uuid", out var uuidProp) ? uuidProp.GetString() : null;
                    if (!string.Equals(uUuid, uuid, StringComparison.OrdinalIgnoreCase)) continue;

                    string name = u.TryGetProperty("name", out var nameProp) ? nameProp.GetString() : "(unknown)";
                    bool banned = u.TryGetProperty("banned", out var bProp) && bProp.ValueKind == JsonValueKind.True;
                    if (banned)
                        return new AuthResult { Authorized = false, Message = "User is BANNED", UserName = name, SystemUuid = uuid };

                    if (u.TryGetProperty("expiresAt", out var expProp) &&
                        expProp.ValueKind == JsonValueKind.String &&
                        !string.IsNullOrEmpty(expProp.GetString()) &&
                        DateTime.TryParse(expProp.GetString(), CultureInfo.InvariantCulture,
                            DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal, out var expDate) &&
                        expDate <= DateTime.UtcNow)
                    {
                        return new AuthResult { Authorized = false, Message = "License EXPIRED", UserName = name, SystemUuid = uuid };
                    }

                    return new AuthResult { Authorized = true, Message = "Authorized", UserName = name, SystemUuid = uuid };
                }

                return new AuthResult { Authorized = false, Message = "System UUID not registered", SystemUuid = uuid };
            }
            catch (JsonException)
            {
                return new AuthResult { Authorized = false, Message = "Invalid JSON from server", SystemUuid = uuid };
            }
        }
    }
}
