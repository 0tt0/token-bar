// 内置源的标识、显示名、用量页与登录提示。四个 fetcher 各自一个文件。

export const BUILTIN_IDS = ["claude", "codex", "gemini", "grok"];

export const NAMES = { claude: "Claude", codex: "Codex", gemini: "Gemini", grok: "Grok" };

export const USAGE_URLS = {
  claude: "https://claude.ai/settings/usage",
  codex: "https://chatgpt.com/settings/usage?tab=overview",
  gemini: "https://gemini.google.com",
  grok: "https://grok.com",
};

export const HINTS = {
  claude: "Run `claude` to sign in, or paste credentials in Settings",
  codex: "Run `codex login`",
  gemini: "Run `gemini` to sign in with Google",
  grok: "Run `grok` to sign in",
};

export const PATHS = {
  claude: "~/.claude/.credentials.json",
  codex: "~/.codex/auth.json",
  gemini: "~/.gemini/oauth_creds.json",
  grok: "~/.grok/auth.json",
};
