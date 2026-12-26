# 更新スケジュール

イベント・展覧会カレンダーは **毎日自動更新** する。

## 自動でやること

1. GitHub Actions が毎日 06:00 JST に `scripts/update-events.mjs` を実行する
2. 公式の美術館、ファッションウィーク、映画祭、アーティストページから予定を取る
3. `public/events.json` と `public/update-status.json` を更新して `main` に commit する
4. Vercel が `main` の push を受けて本番へ反映する

手動で回す場合:

```bash
npm run update-events
```

終わった予定は次回の取得で外れる。取得に失敗したソースだけ、前回の未来分を残す。

## 対象

- 美術: 東京・京都の主要館の公式展覧会ページ
- ファッション: Rakuten Fashion Week TOKYO と Creative Space 8/
- 映画: TIFF、日比谷、すみだ、新宿、麻布台の公式ページ。会期が公開されたら入る
- 音楽: `data/sources.json` に公式URLがある core artists の東京・京都公演

集約サイトの転載はしない。詳細は [`SOURCES.md`](../SOURCES.md)。

## Notion

公開URLを1つ貼るだけ。データ更新のたびに Notion 側は触らなくてよい。
