# 板豆腐快閃

用鏡頭玩的切豆腐遊戲，坐著就能玩。靈感來自網頁遊戲《斬擊豆腐》。

- **當豆腐**：左右移動頭，閃過主廚的刀。動得夠快會衝刺。
- **當廚師**：對著鏡頭揮手就是揮刀，直砍、斜劈、橫切都可以。用電腦玩還能兩手各拿一把。

第一次打開要連網路。等開始畫面顯示「已經存好」，之後沒有網路也能玩。

目前用電腦版 Chrome 測過，手機和平板還沒用實機測試。

## 鏡頭畫面

只在你的瀏覽器裡運算，不上傳、不存檔。

## 在自己的電腦上跑

```
python3 server.py
```

然後用 Chrome 開 http://localhost:5178。

改過檔案之後，先更新離線清單，再跑測試：

```
node tools/stamp.mjs
node --test test/*.test.mjs
```

## 用到的東西

- 動作偵測：Google MediaPipe，Apache License 2.0，授權全文在 `vendor/mediapipe/LICENSE`
- 標題字型：Google Fonts 的 Chiron GoRound TC
