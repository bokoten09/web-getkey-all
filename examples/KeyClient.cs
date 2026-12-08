using System;
using System.Net.Http;
using System.Net.Http.Json;
using System.Text.Json;
using System.Threading.Tasks;
public static class KeyClient {
    public static string BaseUrl = "https://THAY-TEN.workers.dev";
    private static readonly HttpClient Client = new() { Timeout = TimeSpan.FromSeconds(10) };
    public record Result(bool Ok, string Status, long ExpiresAt);
    public static async Task<Result> VerifyAsync(string key, string deviceId) {
        try {
            using var response = await Client.PostAsJsonAsync(BaseUrl + "/api/verify", new { key = key.Trim(), device_id = deviceId });
            if ((int)response.StatusCode >= 500 || (int)response.StatusCode == 429) return new(false,"SERVER_UNAVAILABLE",0);
            using var result = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            var d = result.RootElement;
            return response.IsSuccessStatusCode && d.GetProperty("ok").GetBoolean()
                ? new(true,"active",d.GetProperty("expires_at").GetInt64())
                : new(false,d.GetProperty("error").GetString() ?? "UNKNOWN",0);
        } catch (HttpRequestException) { return new(false,"SERVER_UNAVAILABLE",0); }
          catch (TaskCanceledException) { return new(false,"SERVER_UNAVAILABLE",0); }
          catch (JsonException) { return new(false,"SERVER_UNAVAILABLE",0); }
    }
}
