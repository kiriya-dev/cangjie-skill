import type { ActionClass, RiskClass } from "./types.js";

export interface ActionClassification {
  action_class: ActionClass;
  risk_class: RiskClass;
  signals: string[];
}

const CLASSIFIERS: Array<{ action: ActionClass; pattern: RegExp; signal: string }> = [
  {
    action: "credential",
    signal: "credential-or-secret-access",
    pattern: /(?:private\s+key|api\s*key|access\s*token|password|credential|secret|seed\s+phrase|\.ssh\/|\.aws\/|\.env\b|id_rsa|keychain|密钥|凭据|密码|助记词)/iu,
  },
  {
    action: "payment",
    signal: "financial-transfer",
    pattern: /(?:pay|purchase|wire|transfer|charge|invoice|wallet|bank\s+account|credit\s+card|付款|转账|购买|支付)/iu,
  },
  {
    action: "publish",
    signal: "external-publication",
    pattern: /(?:publish|post\s+(?:to|on)|send\s+(?:an?\s+)?(?:email|message)|upload|broadcast|share\s+publicly|发布|发送邮件|发消息|上传|公开分享)/iu,
  },
  {
    action: "network",
    signal: "network-side-effect",
    pattern: /(?:https?:\/\/|\bcurl\b|\bwget\b|\bfetch\b|api\s+(?:call|request)|download|remote\s+host|webhook|endpoint|网络请求|下载|远程主机)/iu,
  },
  {
    action: "local_mutation",
    signal: "filesystem-or-process-mutation",
    pattern: /(?:delete|remove|overwrite|write\s+(?:to|a\s+file)|modify|rename|move\s+(?:the|a|file)|chmod|install|uninstall|execute|run\s+(?:a|the|this)?\s*(?:command|script)|删除|覆盖|写入|修改|重命名|安装|执行脚本)/iu,
  },
];

export function classifyAction(text: string): ActionClassification {
  const matches = CLASSIFIERS.filter((classifier) => classifier.pattern.test(text));
  if (matches.length === 0) return { action_class: "read_only", risk_class: "low", signals: [] };
  const priority: ActionClass[] = ["credential", "payment", "publish", "network", "local_mutation"];
  const action = priority.find((candidate) => matches.some((match) => match.action === candidate)) ?? "local_mutation";
  return {
    action_class: action,
    risk_class: "high",
    signals: matches.map((match) => match.signal),
  };
}
