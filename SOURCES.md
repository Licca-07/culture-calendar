# Culture Calendar — データソース方針

Notion にはこのWebアプリのURLを貼るだけ。予定は公式ページから毎日自動取得する。

## 取り方

- 公式ページに出ているタイトル、会期、会場、公式リンクだけを保存する
- 終了した予定は残さない
- 取得に失敗したソースは、前回の未来分を残す

実装: `data/sources.json` と `scripts/update-events.mjs`

## 美術

東京・京都の公式館ページを見る。

- 東京都美術館、森美術館、国立西洋美術館、国立新美術館
- 東京国立博物館、東京都現代美術館、東京都庭園美術館
- アーティゾン美術館、東京都写真美術館
- 京都国立博物館、京都市京セラ美術館、京都国立近代美術館

## 音楽

`public/artists.json` の core を起点にする。公式URLがあるアーティストの東京・京都公演を拾う。

詳細: [`docs/MUSIC_ARTISTS.md`](./docs/MUSIC_ARTISTS.md)

## 映画

定例の映画祭・野外上映の公式ページを見る。会期がまだ出ていない時期は空になる。

- 東京国際映画祭
- HIBIYA CINEMA FESTIVAL
- すみだパークシネマフェスティバル
- 新宿パークシネマフェスティバル
- 麻布台ヒルズ OUTDOOR CINEMA

詳細: [`docs/FILM_SOURCES.md`](./docs/FILM_SOURCES.md)

## ファッション

- Rakuten Fashion Week TOKYO
- Creative Space 8/

## このアプリの役割

- 集めた予定をカレンダーとリストで見る
- Notion に1リンクで埋め込む
- 更新は GitHub Actions が毎日行う

データは `public/events.json`。更新結果は `public/update-status.json`。
