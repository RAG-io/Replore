import { describe, it, expect } from "vitest";
import { createSessionToken, verifySessionToken, getSessionAccessToken } from "../src/core/auth/jwt";
import { AuthUser } from "../src/core/auth/types";

const testUser: AuthUser = {
  id: "12345",
  login: "test-coder",
  name: "Test Coder",
  email: "test@coder.com",
  avatarUrl: "https://github.com/test-coder.png",
  htmlUrl: "https://github.com/test-coder",
};

describe("Authentication & JWT Session Management", () => {
  it("creates and verifies a valid signed session token", async () => {
    const token = await createSessionToken({
      user: testUser,
      accessToken: "gho_sample_token_12345",
    });

    expect(typeof token).toBe("string");
    expect(token.split(".").length).toBe(3);

    const result = await verifySessionToken(token);
    expect(result.valid).toBe(true);
    expect(result.session).not.toBeNull();
    expect(result.session?.user.login).toBe("test-coder");
    expect(result.session?.accessToken).toBe("gho_sample_token_12345");
  });

  it("fails verification if the token has been tampered with", async () => {
    const token = await createSessionToken({
      user: testUser,
      accessToken: "gho_sample_token_12345",
    });

    const parts = token.split(".");
    expect(parts.length).toBe(3);
    const tamperedSig = (parts[2] || "").slice(0, -2) + "xx";
    const tamperedToken = `${parts[0]}.${parts[1]}.${tamperedSig}`;

    const result = await verifySessionToken(tamperedToken);
    expect(result.valid).toBe(false);
    expect(result.session).toBeNull();
  });

  it("fails verification for malformed token strings", async () => {
    const res1 = await verifySessionToken("not-a-jwt");
    expect(res1.valid).toBe(false);

    const res2 = await verifySessionToken("");
    expect(res2.valid).toBe(false);
  });

  it("extracts session access token correctly", async () => {
    const token = await createSessionToken({
      user: testUser,
      accessToken: "gho_valid_oauth_token",
    });

    const extracted = await getSessionAccessToken(token);
    expect(extracted).toBe("gho_valid_oauth_token");
  });

  it("returns undefined for demo access tokens to fallback cleanly", async () => {
    const token = await createSessionToken({
      user: testUser,
      accessToken: "demo_token_authenticated_replore_user",
    });

    const extracted = await getSessionAccessToken(token);
    expect(extracted).toBeUndefined();
  });
});
