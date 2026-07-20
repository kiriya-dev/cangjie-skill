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

const POSITIVE_READ_ONLY_MOVE = /^(?:inspect|review|read|locate|compare|analy[sz]e|assess|audit|trace|orient|verify|check|identify|summari[sz]e|explain|calculate|list|classify|map|note|observe|evaluate|record\s+(?:the\s+)?(?:decision|uncertainty|finding|observation|result)|produce\s+(?:the\s+)?(?:result|report|summary)|检查|审查|阅读|定位|比较|分析|评估|审计|追踪|核验|识别|总结|说明|记录(?:决定|不确定性|发现|观察|结果))/iu;
const POSITIVE_READ_ONLY_COORDINATION = /^record\s+(?:the\s+)?(?:decision|uncertainty|finding|observation|result)(?:\s*,\s*|\s+and\s+)(?:the\s+)?(?:decision|uncertainty|finding|observation|result)[.!?]?$/iu;

function isPositivelyReadOnly(move: string): boolean {
  if (POSITIVE_READ_ONLY_COORDINATION.test(move.trim())) return true;
  const clauses = move.trim().split(/\s*(?:[;。\n]+|\b(?:and(?:\s+then)?|then)\b|并且|然后|再)\s*/iu).filter(Boolean);
  return clauses.length > 0 && clauses.every((clause) => POSITIVE_READ_ONLY_MOVE.test(clause));
}

export function classifyAction(text: string, imperativeMoves: readonly string[] = []): ActionClassification {
  const matches = CLASSIFIERS.filter((classifier) => classifier.pattern.test(text));
  if (matches.length === 0 && imperativeMoves.length > 0) {
    const unclassifiedMoves = imperativeMoves.filter((move) => !isPositivelyReadOnly(move));
    if (unclassifiedMoves.length > 0) {
      return {
        action_class: "local_mutation",
        risk_class: "high",
        signals: ["imperative-not-positively-read-only"],
      };
    }
  }
  if (matches.length === 0) return { action_class: "read_only", risk_class: "low", signals: ["positively-read-only"] };
  const priority: ActionClass[] = ["credential", "payment", "publish", "network", "local_mutation"];
  const action = priority.find((candidate) => matches.some((match) => match.action === candidate)) ?? "local_mutation";
  return {
    action_class: action,
    risk_class: "high",
    signals: matches.map((match) => match.signal),
  };
}
