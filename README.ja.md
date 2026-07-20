# Cangjie Playable Knowledge

> 書籍、動画・ポッドキャストの文字起こし、講座、大規模コーパスを、追跡可能で組み合わせ可能な Knowledge Pack にコンパイルし、Claude Code と Codex から同じ入口で利用します。

これは [`kangarooking/cangjie-skill`](https://github.com/kangarooking/cangjie-skill) の upstream-compatible fork です。RIA-TV++、専門 extractor、pressure test の方法論を維持しつつ、「多数の子 Skill を生成・インストールする」方式を「1 個の Cangjie Skill + データとしての Playable Knowledge Pack」に変更しています。

## 主な境界

- Claude Code と Codex は同じ Pack、schema、CLI、検索、安全ゲートを使用します。
- active な Play unit は必ず安定した source span と compiler receipt に遡れます。
- 矛盾、古い claim、source 内の命令、高リスク、degradation を隠しません。
- 構造化 window、window 単位の atomic checkpoint、closure-driven Knowledge reuse、依存関係 invalidation により百万文字規模と増分 rebuild を扱います。
- Learn は read-only material projection のみを渡し、学習者状態の権限を保持します。

## Quick start

Node.js 22+ が必要です。

```bash
npm ci
npm run build
node dist/src/cli.js ingest --pack ./my-pack --source ./book.md
node dist/src/cli.js build --pack ./my-pack --profile portable
node dist/src/cli.js validate --pack ./my-pack
node dist/src/cli.js play --pack ./my-pack --goal "根拠付きで方法を比較する" --mode compare --host codex
```

Claude Code では `--host claude-code` を使用します。利用モードは `orient`、`locate`、`trace`、`compare`、`apply`、`compose`、`learn`、`audit` です。Play は read-only の計画を返し、ファイル変更、ネットワーク、公開、支払い、認証情報の権限を取得しません。

## Learn と evolution

```bash
node dist/src/cli.js ingest --pack ./learn-pack --learn-projection ./projection.json
node dist/src/cli.js build --pack ./learn-pack --profile learn

node dist/src/cli.js eval --pack ./my-pack --evolution ./candidate.json
node dist/src/cli.js record --pack ./my-pack --evolution ./verified-edit.json
```

Learn は `annotated` / `verified` material のみ受け付け、claim 自身の evidence status を上限とします。Evolution は repository 固定の ground-truth scenario suite を使い、各 scenario 定義 hash を receipt に結び付けます。実際の scenario pass ratio が厳密に改善しない edit は拒否され、呼び出し側が指定した `--scenarios` や自己申告 score も受け付けません。Pack は不可視 generation に書き込み、1 個の atomic `.current` pointer で commit します。

## Verification

```bash
npm test
npm run typecheck
npm run build
npm run eval
python3 /Users/arianx/.codex/skills/.system/skill-creator/scripts/quick_validate.py .
```

決定論的な V1 profile は `portable` です。semantic provider が記録されていない `deep` build は fail closed します。設計全体は `docs/superpowers/specs/2026-07-21-cangjie-playable-knowledge-design.md`、upstream 同期規約は `UPSTREAM.md` を参照してください。

## License

MIT。Upstream の由来と固定した fork base は `UPSTREAM.md` に記録しています。
