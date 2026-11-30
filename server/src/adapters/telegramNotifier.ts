export type AlertSeverity = 'INFO' | 'SUCCESS' | 'WARN' | 'CRITICAL';

export interface TelegramAlertInput {
  severity: AlertSeverity;
  title: string;
  lines: string[];
  throttleKey?: string;
  throttleMs?: number;
}

export interface TelegramSendResult {
  ok: boolean;
  configured: boolean;
  throttled?: boolean;
  message: string;
}

export interface TelegramNotifierOptions {
  botToken?: string;
  chatId?: string;
  fetchImpl?: typeof fetch;
}

const SEVERITY_LABELS: Record<AlertSeverity, string> = {
  INFO: '안내',
  SUCCESS: '완료',
  WARN: '주의',
  CRITICAL: '확인필요',
};

export function formatTelegramAlertText(input: Pick<TelegramAlertInput, 'severity' | 'title' | 'lines'>): string {
  const tag = SEVERITY_LABELS[input.severity];
  const body = input.lines
    .map((l) => l.trim())
    .filter(Boolean)
    .join('\n');
  return `[모아셀렉트 / ${tag}] ${input.title.trim()}${body ? `\n${body}` : ''}`.slice(0, 3900);
}

export class TelegramNotifier {
  private readonly overrideToken?: string;
  private readonly overrideChatId?: string;
  private readonly fetchImpl: typeof fetch;
  private readonly lastSentByKey = new Map<string, number>();

  constructor(options: TelegramNotifierOptions = {}) {
    this.overrideToken = options.botToken;
    this.overrideChatId = options.chatId;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  private resolveCredentials(): { botToken: string; chatId: string } {
    const botToken = (this.overrideToken ?? process.env.TELEGRAM_BOT_TOKEN ?? '').trim();
    const chatId = (this.overrideChatId ?? process.env.TELEGRAM_CHAT_ID ?? '').trim();
    return { botToken, chatId };
  }

  public isConfigured(): boolean {
    const { botToken, chatId } = this.resolveCredentials();
    return Boolean(botToken && chatId);
  }

  public async sendAlert(input: TelegramAlertInput): Promise<TelegramSendResult> {
    const { botToken, chatId } = this.resolveCredentials();
    if (!botToken || !chatId) {
      return {
        ok: false,
        configured: false,
        message: '텔레그램 봇 토큰 또는 채팅 ID 미설정',
      };
    }

    const now = Date.now();
    if (input.throttleKey && input.throttleMs && input.throttleMs > 0) {
      const prev = this.lastSentByKey.get(input.throttleKey);
      if (prev && now - prev < input.throttleMs) {
        return {
          ok: true,
          configured: true,
          throttled: true,
          message: '동일 알림 중복 전송 억제됨',
        };
      }
    }

    const text = formatTelegramAlertText(input);
    try {
      const res = await this.fetchImpl(`https://api.telegram.org/bot${botToken}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text,
          disable_web_page_preview: true,
        }),
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) {
        return {
          ok: false,
          configured: true,
          message: `텔레그램 전송 실패 (HTTP ${res.status})`,
        };
      }
      if (input.throttleKey) {
        this.lastSentByKey.set(input.throttleKey, now);
      }
      return {
        ok: true,
        configured: true,
        message: '텔레그램 실시간 알림 전송 완료',
      };
    } catch (err) {
      return {
        ok: false,
        configured: true,
        message: `텔레그램 네트워크 오류 (${err instanceof Error ? err.message : String(err)})`,
      };
    }
  }
}
