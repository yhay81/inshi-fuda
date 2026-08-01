# 指標

実利用は `product_events.is_qa = 0` だけを集計する。

## 流れ

- `visited`: サービスを開いた匿名利用者
- `listing_created`: 札を作った匿名利用者
- `trainer_id_copied`: 9桁をコピーした匿名利用者と対象札
- `follow_confirmed`: ゲーム内でフォローできたと返した匿名利用者と対象札
- `board_filtered`: 公開盤を条件で絞った匿名利用者
- `listing_managed`: 状態変更、延長を行った作成者
- `returned`: 同じブラウザーから再訪した匿名利用者の概数

イベントは名称、匿名セッション、対象札、JSTの日付の組み合わせで1日1件に制限する。`npm run metrics` で本番、`npm run metrics -- -Local` でローカルD1を集計する。
