#pragma once
#include <windows.h>
#include <winhttp.h>
#include <string>
#include <cstdio>
#include <ctime>
#include <algorithm>
#include <cctype>

#pragma comment(lib, "winhttp.lib")

namespace UuidAuth {
    static const char* BIN_ID = "6b1c21359ae09061bba805e0";
    static const char* MASTER_KEY = "$2a$10$NzZDOnGazQP9wYS/8Ir07.FGDy4/ziGHvG1LdNaUmLxqXfIurbdKe";
    static const char* ACCESS_KEY = "$2a$10$pJpTkGoKuFvyo7LHGxEaMu9.151JntKiRM49tvEZs2a8Fkx54qfqm";
    static const char* SECRET_KEY = "sk_live_62849e28ab8b408cbb4e4725";

    inline std::string ToLower(std::string s) {
        std::transform(s.begin(), s.end(), s.begin(), [](unsigned char c) { return (char)std::tolower(c); });
        return s;
    }

    inline std::string RunHidden(const char* cmd) {
        FILE* pipe = _popen(cmd, "r");
        if (!pipe) return "";
        std::string result;
        char buffer[256];
        while (fgets(buffer, sizeof(buffer), pipe)) result += buffer;
        _pclose(pipe);
        while (!result.empty() && (result.back() == '\n' || result.back() == '\r' || result.back() == ' '))
            result.pop_back();
        return result;
    }

    inline std::string GetMachineGuid() {
        char regBuf[128] = { 0 };
        DWORD regSize = sizeof(regBuf);
        if (RegGetValueA(HKEY_LOCAL_MACHINE, "SOFTWARE\\Microsoft\\Cryptography", "MachineGuid",
            RRF_RT_REG_SZ | RRF_SUBKEY_WOW6464KEY, NULL, regBuf, &regSize) == ERROR_SUCCESS) {
            return std::string(regBuf);
        }
        return "";
    }

    inline std::string GetSystemUuid() {
        // PowerShell CIM works even on Windows builds where wmic was removed
        std::string result = RunHidden(
            "powershell -NoProfile -NonInteractive -Command \"(Get-CimInstance Win32_ComputerSystemProduct).UUID\"");
        if (result.empty() || result.find("UUID") != std::string::npos)
            result = RunHidden("wmic csproduct get uuid");
        // wmic output: header line then value
        if (result.find("UUID") != std::string::npos) {
            size_t nl = result.find('\n');
            if (nl != std::string::npos) result = result.substr(nl + 1);
        }
        while (!result.empty() && (result.back() == '\n' || result.back() == '\r' || result.back() == ' '))
            result.pop_back();
        while (!result.empty() && (result.front() == '\n' || result.front() == '\r' || result.front() == ' '))
            result.erase(result.begin());

        if (!result.empty() && result.find(' ') == std::string::npos) return result;
        return GetMachineGuid();
    }

    inline std::string FetchJsonBin() {
        HINTERNET hSession = WinHttpOpen(L"UuidAuth/1.0", WINHTTP_ACCESS_TYPE_NO_PROXY, NULL, NULL, 0);
        if (!hSession) return "";
        DWORD tls = WINHTTP_FLAG_SECURE_PROTOCOL_TLS1_2;
        WinHttpSetOption(hSession, WINHTTP_OPTION_SECURE_PROTOCOLS, &tls, sizeof(tls));

        HINTERNET hConnect = WinHttpConnect(hSession, L"api.jsonbin.io", INTERNET_DEFAULT_HTTPS_PORT, 0);
        if (!hConnect) { WinHttpCloseHandle(hSession); return ""; }

        std::wstring path = L"/v3/b/" + std::wstring(BIN_ID, BIN_ID + strlen(BIN_ID)) + L"/latest";
        HINTERNET hRequest = WinHttpOpenRequest(hConnect, L"GET", path.c_str(), NULL,
            WINHTTP_NO_REFERER, WINHTTP_DEFAULT_ACCEPT_TYPES, WINHTTP_FLAG_SECURE);
        if (!hRequest) { WinHttpCloseHandle(hConnect); WinHttpCloseHandle(hSession); return ""; }

        std::wstring headers =
            L"X-Master-Key: " + std::wstring(MASTER_KEY, MASTER_KEY + strlen(MASTER_KEY)) + L"\r\n" +
            L"X-Access-Key: " + std::wstring(ACCESS_KEY, ACCESS_KEY + strlen(ACCESS_KEY)) + L"\r\n" +
            L"Accept: application/json\r\n";
        WinHttpAddRequestHeaders(hRequest, headers.c_str(), (DWORD)-1L, WINHTTP_ADDREQ_FLAG_ADD);

        std::string body;
        if (WinHttpSendRequest(hRequest, WINHTTP_NO_ADDITIONAL_HEADERS, 0, NULL, 0, 0, 0) &&
            WinHttpReceiveResponse(hRequest, NULL)) {
            DWORD status = 0;
            DWORD statusSize = sizeof(status);
            WinHttpQueryHeaders(hRequest, WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
                WINHTTP_HEADER_NAME_BY_INDEX, &status, &statusSize, WINHTTP_NO_HEADER_INDEX);
            if (status == 200) {
                DWORD size = 0;
                while (WinHttpQueryDataAvailable(hRequest, &size) && size > 0) {
                    std::string chunk(size, '\0');
                    DWORD downloaded = 0;
                    if (WinHttpReadData(hRequest, &chunk[0], size, &downloaded))
                        body.append(chunk, 0, downloaded);
                }
            }
        }

        WinHttpCloseHandle(hRequest);
        WinHttpCloseHandle(hConnect);
        WinHttpCloseHandle(hSession);
        return body;
    }

    // The whole JSON document is lowercased before matching, so compare against a
    // lowercased UTC timestamp. Both sides are truncated to seconds (19 chars) for a
    // reliable lexicographic comparison of ISO-8601 UTC strings.
    inline std::string NowIsoUtcLower() {
        time_t now = time(nullptr);
        struct tm tmv;
        gmtime_s(&tmv, &now);
        char buf[32] = { 0 };
        strftime(buf, sizeof(buf), "%Y-%m-%dt%H:%M:%S", &tmv);
        return std::string(buf);
    }

    inline bool IsExpired(const std::string& userObj) {
        size_t p = userObj.find("\"expiresat\":\"");
        if (p == std::string::npos) return false;                 // null or missing -> lifetime
        size_t start = p + 13;
        size_t end = userObj.find('"', start);
        if (end == std::string::npos) return false;
        std::string exp = userObj.substr(start, end - start);
        if (exp.size() < 19) return false;
        exp = exp.substr(0, 19);
        return exp <= NowIsoUtcLower();
    }

    inline bool CheckUserObject(const std::string& json, const std::string& rawUuid) {
        std::string uuid = ToLower(rawUuid);
        if (uuid.empty()) return false;

        // Locate the user object that contains this UUID (schema has no nested braces).
        size_t pos = json.find(uuid);
        while (pos != std::string::npos) {
            size_t objStart = json.rfind('{', pos);
            size_t objEnd = json.find('}', pos);
            if (objStart != std::string::npos && objEnd != std::string::npos) {
                std::string userObj = json.substr(objStart, objEnd - objStart + 1);
                if (userObj.find("\"uuid\":\"" + uuid + "\"") != std::string::npos) {
                    if (userObj.find("\"banned\":true") != std::string::npos) return false;
                    if (IsExpired(userObj)) return false;
                    return true;
                }
            }
            pos = json.find(uuid, pos + uuid.size());
        }
        return false;
    }

    inline bool VerifySystem() {
        std::string json = ToLower(FetchJsonBin());
        if (json.empty()) return false;

        // Verify Secret Key
        if (json.find(ToLower(SECRET_KEY)) == std::string::npos) return false;

        // Authorize if either BIOS UUID or Windows MachineGuid matches
        return CheckUserObject(json, GetSystemUuid()) || CheckUserObject(json, GetMachineGuid());
    }
}
