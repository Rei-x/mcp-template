import { createApp } from "@/app";
import { authFromEnv } from "@/kit/auth";
import { brandFromEnv, createPages, wantsHtml } from "@/kit/ui";

const pages = createPages({ hue: 30, lang: "pl", name: "Test" });
const app = createApp(authFromEnv({ AUTH_MODE: "none" }, "Test"));
const evil = '"><script>alert(1)</script>';

describe("pages", () => {
  it("render as complete documents without outside resources", () => {
    const html = pages.login({
      form: {
        action: "/authorize",
        fields: [{ label: "E-mail", name: "email", value: "a@example.com" }],
        hidden: { state: "a&b" },
        submit: "Dalej",
      },
      title: "Zaloguj się",
    });
    expect(html.startsWith('<!doctype html><html lang="pl">')).toBeTruthy();
    expect(html).toContain('<input name="state" type="hidden" value="a&amp;b"');
    expect(html).toContain('value="a@example.com"');
    expect(html).toContain(":root{--hue:30}");
    expect(html).not.toMatch(/<script|<link|@import|url\(/u);
  });

  it("escape everything that comes from outside", () => {
    const html = [
      pages.login({
        app: evil,
        error: evil,
        form: {
          action: "/a",
          fields: [{ label: evil, name: "email", value: evil }],
          hidden: { state: evil },
          submit: evil,
        },
        title: evil,
      }),
      pages.error({ text: evil, title: evil }),
      pages.success({ text: evil, title: evil }),
    ].join("");
    expect(html).not.toContain("<script>");
  });

  it("keep consent fields and the nonce", () => {
    const html = pages.consent({
      app: evil,
      form: {
        action: "/consent",
        allow: "Zezwól",
        decisionName: "decision",
        deny: "Anuluj",
        failed: "Błąd",
        groups: [
          {
            name: "Notes",
            scopes: [
              { checked: true, label: "Odczyt", value: "notes:read" },
              { label: "Zapis", value: "notes:write" },
            ],
          },
        ],
        hidden: { transaction: "abc" },
        id: "oauth-consent",
        pending: "Łączenie…",
        scopeName: "scope",
      },
      nonce: "n0nce",
      title: "Dostęp",
    });
    expect(html).toContain('id="oauth-consent"');
    expect(html).toContain('name="transaction" type="hidden" value="abc"');
    expect(html).toMatch(/checked="" name="scope" value="notes:read"/u);
    expect(html).not.toMatch(/checked="" name="scope" value="notes:write"/u);
    expect(html.match(/<script[^>]*>/gu)).toStrictEqual([
      '<script nonce="n0nce">',
    ]);
  });

  it("take name, language and hue from the environment", () => {
    expect(
      brandFromEnv(
        { SERVER_NAME: "Mine", UI_HUE: "0", UI_LANG: "pl" },
        { name: "Default" }
      )
    ).toStrictEqual({ hue: 0, lang: "pl", name: "Mine" });
    expect(brandFromEnv({ UI_HUE: "red}" }, { name: "Default" })).toStrictEqual(
      { name: "Default" }
    );
  });

  it("are recognised by the Accept header", () => {
    expect(wantsHtml(new Request("https://mcp.example"))).toBeFalsy();
  });

  it.each(["/", "/secret-path"])(
    "tell browsers there is nothing at %s without repeating it",
    async (path) => {
      const response = await app.request(path, {
        headers: { Accept: "text/html,*/*" },
      });
      expect(response.status).toBe(404);
      const html = await response.text();
      expect(html).toContain("There is no page here");
      expect(html).not.toContain("secret-path");
    }
  );

  it("leave the plain answer for other clients", async () => {
    const response = await app.request("/secret-path");
    expect(response.status).toBe(404);
    await expect(response.text()).resolves.toBe("404 Not Found");
  });
});
