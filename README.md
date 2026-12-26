# Culture Calendar

京都⇄東京の **音楽 + 美術 + ファッション + 映画** イベントカレンダー（公開Webアプリ）。  
Notion にはこのサイトのURLを貼るだけ。

**更新頻度: 毎日自動**（[`docs/UPDATE_CADENCE.md`](./docs/UPDATE_CADENCE.md)）

## 公開URL

| 場所 | URL |
|------|-----|
| GitHub（ソース・公開） | https://github.com/Licca-07/culture-calendar |
| GitHub Pages | https://licca-07.github.io/culture-calendar/ |
| Vercel（恒久・推奨） | 下の「Vercelセットアップ」後に確定 |

仮デプロイ（約60分で失効）: https://temporary-brisk-meteor-5izq1x0.vercel.app  
Claim: https://vercel.com/claim-deployment?code=7243014e-efcf-45d0-9f97-37c41c64de67

## Vercelセットアップ（1回だけ・恒久公開）

1. https://vercel.com/new を開く（GitHub連携）
2. `Licca-07/culture-calendar` を Import
3. Framework: **Vite** / Build: `npm run build` / Output: `dist`
4. Deploy
5. 出たURLを Notion に貼る

以降は GitHub Actions が毎日公式ページを見て `events.json` を更新し、`main` への push で Vercel に反映する。

## データソース

| 分野 | 本線 |
|------|------|
| 美術 | 東京・京都の公式館ページ |
| 音楽 | 公式URLがある core artists の東京・京都公演 |
| 映画 | 定例シネマフェスと TIFF の公式ページ（[`docs/FILM_SOURCES.md`](./docs/FILM_SOURCES.md)） |
| ファッション | Rakuten Fashion Week TOKYO / Creative Space 8/ |

- `public/artists.json` … 追う作家
- `public/events.json` … カレンダー本体

## 開発

```bash
npm install
npm run dev
```

## 自動更新

```bash
npm run update-events
```

毎日 06:00 JST に GitHub Actions が同じ処理を行う。詳細は `docs/UPDATE_CADENCE.md`。
