import { describe, expect, it } from "vitest";
import { translate } from ".";

const hi = (s: string) => translate(s, undefined, "hi");

describe("server messages in Hindi", () => {
  it("translates exact backend and network messages", () => {
    expect(hi("Incorrect mobile number, username or password")).toBe("मोबाइल नंबर या पासवर्ड गलत है");
    expect(hi("Enter a valid 10-digit Indian mobile number")).toBe("10 अंक का सही मोबाइल नंबर लिखें");
    expect(hi("Cannot reach the server. Check your internet connection.")).toBe("इंटरनेट नहीं चल रहा। इंटरनेट चालू करके फिर कोशिश करें।");
    expect(hi("Passwords do not match")).toBe("दोनों पासवर्ड एक जैसे नहीं हैं");
  });

  it("translates messages with numbers through patterns", () => {
    expect(hi("Password must be at least 8 characters")).toBe("पासवर्ड कम से कम 8 अक्षर का होना चाहिए");
    expect(hi("Maximum 50 cans per product")).toBe("एक पानी की ज़्यादा से ज़्यादा 50 कैन");
    expect(hi("Delivery must be scheduled at least 2 hours from now")).toBe("डिलीवरी का समय अभी से कम से कम 2 घंटे बाद का चुनें");
    expect(hi("At least 6 characters")).toBe("कम से कम 6 अक्षर");
    expect(hi("Request failed with status code 502")).toBe("कुछ गड़बड़ हो गई (कोड 502)। फिर से कोशिश करें।");
  });

  it("translates 'field: message' validation errors, including nested fields", () => {
    expect(hi("customer.mobile: Enter a valid 10-digit Indian mobile number")).toBe("मोबाइल नंबर: 10 अंक का सही मोबाइल नंबर लिखें");
    expect(hi("address.house_no: Field required")).toBe("मकान नंबर: यह भरना ज़रूरी है");
    expect(hi("items.0.quantity: Input should be less than or equal to 500")).toBe("कितनी कैन: 500 या उससे कम लिखें");
    expect(hi("reason: String should have at least 3 characters")).toBe("कारण: कम से कम 3 अक्षर लिखें");
  });

  it("leaves English alone in English mode", () => {
    expect(translate("Incorrect OTP", undefined, "en")).toBe("Incorrect OTP");
  });
});
