# 野球投球に関する官能評価

野球投球実験の実験前アンケート，摩擦試験アンケート，投球実験アンケートを iPad または PC で実施し，VAS を記録する静的 Web アプリです．参加者IDで3種類の回答を統合します．

## ファイル構成

| ファイル | 内容 |
| --- | --- |
| `index.html`，`style.css`，`app.js` | 画面と実験者ログイン，保存・同期の制御 |
| `survey.js`，`response.js` | 質問，条件，VAS と参加者向け回答画面 |
| `storage.js` | IndexedDB の確定回答，下書き，送信待ちキュー |
| `admin.js`，`csv-export.js` | 回答一覧・詳細・修正・競合確認と33列のCSV |
| `firebase-config.js`，`firebase-service.js` | Firebase の公開用 Web 設定，認証，Firestore 接続 |
| `firestore.rules`，`firebase.json` | Firestore Security Rules と CLI／Emulator 設定 |
| `sw.js`，`manifest.json`，`icons/` | オフライン起動，ホーム画面への追加 |
| `tests/` | データ・ブラウザー・同期・Security Rules の検証 |
| `.nojekyll`，`.gitignore` | Pages の静的配信と実験データ・開発用ファイルの除外 |

ビルドは不要です．初回のオンライン認証と同期には，Firebase CDN の JavaScript SDK **13.3.0** の App・Auth・Firestore compat 版を使用します．アプリ本体は Service Worker でキャッシュし，回答は IndexedDB に保存します．

## Firebase の設定

この配布版にはプロジェクト `baseball-vas` の Web 設定を反映済みです．ユーザーが設定済みの Firestore（Standard，`(default)`，東京），Email/Password の有効化，実験者アカウントを使用します．以下の「ルールを公開」と「承認済みドメインを設定」に進んでください．

### ルールを公開

1. Firebase Console で **Baseball VAS**（プロジェクト ID `baseball-vas`）を開きます．
2. **Firestore Database → (default) → ルール**を開きます．
3. エディター全体を `firestore.rules` の全文で置き換え，**公開**します．CLI を使う場合は，このディレクトリーで `firebase deploy --only firestore:rules --project baseball-vas` を実行できます．
4. 許可済み UID は `Cc651tPKQDbiFPs3darg6z8frli2` です．ルール内の `allowed()` が直接照合します．`experimenters` はログイン時の読み取り権限確認用パスです．ドキュメントの作成は不要です．実験者を交代する場合は，Authentication で発行された新しい UID に置き換え，ルールを再公開します．

### 承認済みドメインを設定

**Authentication → 設定 → 承認済みドメイン**で，公開先の `<所有者>.github.io` を追加します．プロトコルやリポジトリのパスは入力しません．独自ドメインで開く場合はそのホスト名を登録します．この実装はメールアドレス・パスワードで直接ログインします．Firebase Console の Web 設定にある `authDomain` はそのまま使用します．

### 別プロジェクトで構築する場合

1. Firebase Console の **プロジェクトを作成**から新しいプロジェクトを作成します．
2. **プロジェクトの設定 → 全般 → マイアプリ**の Web アイコンから Web アプリを登録します．**SDK の設定と構成**で表示される `firebaseConfig` の値を `firebase-config.js` の `window.VAS_FIREBASE_CONFIG` に入力します．管理用のサービスアカウントキーや実験者のパスワードは置きません．
3. **Firestore Database → データベースを作成**で Standard，データベースID `(default)`，希望するロケーション，本番環境モードを選びます．
4. **Authentication → 始める → ログイン方法 → メール／パスワード**を有効にします．**Users → ユーザーを追加**で実験者アカウントを作成し，表示された UID を取得します．
5. `firestore.rules` の `allowed()` に UID を反映してルールを公開し，Pages のホスト名を承認済みドメインに設定します．`index.html` の Content Security Policy にある `frame-src` の Firebase 認証ホストを，新しいプロジェクトの `authDomain` に合わせます．

## GitHub Pages への公開

1. GitHub で静的アプリ用リポジトリを作成します．この ZIP の中身を展開し，リポジトリの **Add file → Upload files** などで登録します．**`index.html` がリポジトリ直下**に来るようにし，`.nojekyll` も含めます．実験データや CSV，パスワード，サービスアカウントキーは登録しません．
2. **リポジトリ → Settings → Pages → Build and deployment**で **Deploy from a branch → main → / (root) → Save** を選択します．
3. 公開処理が完了したら，Pages に表示された HTTPS URL `https://<所有者>.github.io/<リポジトリ>/` を開きます．Firebase で作成した実験者アカウントでログインし，初期画面でクラウド同期状態とオフライン起動の状態を確認します．

アプリの公開を更新する際は，`sw.js` のキャッシュバージョン（初版は `v1`）を変更して配信します．全タブとホーム画面版を閉じて開き直すと新しい版に切り替わります．キャッシュの切替処理は IndexedDB の回答を変更しません．実験の途中で URL やオリジン，Firebase プロジェクトIDを変更すると端末内データの参照先が変わるため，公開先は実験前に固定してください．

## 実験と回答修正

- iPad は横向きで Safari から公開 HTTPS URL を開きます．ホーム画面版を使用する場合は共有メニューの **ホーム画面に追加**から追加し，実際に使用する版をオンラインで開いて，初回ログインとオフライン起動の準備を済ませます．Safari とホーム画面版で保存領域やログインが共有されるとは限らないため，実験中は同じ起動方法を使用します．
- 初期画面でアンケートを選択し，毎回，参加者IDと氏名を入力します．過去の参加者を選択すると登録済みの入力内容を呼び出せます．同一IDで異なる氏名の場合は確認画面で選び直せます．
- 実験前アンケートの球種とロジン頻度は必須です．理由欄は空欄でも進めます．実験前 Q3 と投球実験は指定順で進み，摩擦試験は無塗布・水・ロジンから任意の順で実施できます．
- 入力中の値は下書きとして自動保存します．「次へ」または「回答確定」を押すと確定します．スライダーを動かさずに確定すると50.0です．画面を開いただけの項目は未回答として扱います．
- PC からも同じ公開 URL と実験者アカウントを使用します．**データ管理**から検索・絞り込みを行い，参加者IDを開くと数値，回答位置と更新時刻を確認できます．各画面の **修正** または **下書きを編集** で回答を開き，**回答確定**を押します．端末に氏名がない回答は参加者IDだけで参照できます．
- 任意項目だった変更前後の監査履歴は保存しません．Firestore の送信控えは再送の重複防止用で，前の回答本文は含みません．

## 保存，同期と競合

端末内の確定回答・下書き・送信待ちはオリジン，プロジェクト，認証 UID ごとに分離した IndexedDB に保持します．確定回答と送信待ちへの追加は同じ保存処理で行います．保存エラーが出た場合は画面を閉じずに再試行し，端末内保存が完了したことを確認してください．

- 初期画面の「クラウド同期中」「端末内保存済み・同期待ち」「クラウド同期済み」などで状態を確認します．同期済みはサーバー応答後に表示します．再接続・再起動時に再送し，「再同期」からも再試行できます．
- 参加者の文書 `participants/{participantId}` に条件ごとの確定回答とバージョンを保持します．書き込みは1画面のみの更新と送信控え `participants/{participantId}/receipts/{operationId}` の作成を同じトランザクションで処理します．
- 同じ画面を他端末が更新していたときは，データ管理の詳細で両方の確定回答を確認し，片方を採用します．クラウド側を採用した場合も端末に保存された編集中の下書きは残ります．
- オフラインで使う前に，同じ起動方法でオンラインログインし，初期画面の「アプリのオフライン起動」が「準備済み」になることを確認します．オフライン時は端末内のデータで回答・修正・閲覧・CSV出力を継続できます．Service Worker が利用できない場合は開いている画面で引き続き利用できても，オフラインでの再起動には対応できません．
- ローカル検証モードを使うには，配布フォルダーのコピーを別ポートに配信し，そのコピーの `firebase-config.js` を `window.VAS_FIREBASE_CONFIG = {};` にします．ローカル検証のデータは本番アカウントのデータとは別に保持します．

## CSV 保存

初期画面で **CSV出力**を開き，個人を選んで **個人別CSVを準備**，または **全参加者CSVを準備**を押します．回答詳細から対象者の個人別CSVを選ぶこともできます．画面に競合やクラウドの最新状態を確認できない旨が表示された場合は，記録するファイルの内容を確認してください．

- **CSVをダウンロード**で個人別 `P01_VAS.csv` または一括 `All_Participants_VAS.csv` を保存します．
- iPad の共有が利用できる場合は **共有・ファイルに保存**で「ファイルに保存」を選択できます．通常のダウンロードが使えない場合は **CSVを開く**から Safari の共有メニューを使います．共有もできない場合は **保存できない場合はCSVの内容をコピー**を開き，UTF-8 のテキストに貼り付けて保存します．コピー経由ではアプリによって BOM が省略されることがあるため，保存後にヘッダーと日本語の表示を確認します．
- ダウンロードは UTF-8 BOM 付き，ヘッダーと参加者1名につき1行です．一括出力は参加者ID順で，回答途中や未同期の参加者も含みます．VAS は確定値のみを小数点以下1桁で出力します．未確定は空欄で，0.0 は有効です．自由記述のカンマや改行を引用符で処理し，数式と解釈されやすい値には引用用の単一引用符を付けます．

| 列 | 内容 |
| --- | --- |
| `Participant_ID`，`Name`，`Date` | 参加者ID，その端末に保存された氏名，日本時間の実験日（YYYY-MM-DD） |
| `Pitch_Type`，`Rosin_Frequency`，`Rosin_Reason` | 球種，ロジン頻度（5・25・50・75・95），理由．5は5％以下，95は95％以上 |
| `Pre_{Unapplied/Rosin/PineResin/Water}_{NPB/University/MLB}` | 実験前 Q3 の12列．無塗布，ロジン，松やに，雨の順に，それぞれ MIZUNO NPB 公式球，大学公式球，MLB 公式球のすべりの評価 |
| `Friction_{Unapplied/Water/Rosin}_{Slip/Force}` | 摩擦試験の6列．各条件のすべりやすさ，力の加えやすさ |
| `Pitching_{Unapplied/Water/Rosin}_{Slip/Grip/Force}` | 投球実験の9列．各条件のすべりやすさ，握りやすさ，力の加えやすさ |

列名の正確な一覧は `csv-export.js` の `columns` に記載しています．

## 個人情報とバックアップ

氏名欄の値は端末内に保存し，Firebase に送信しません．Firestore Rules は文書と回答項目を許可リストで検査します．自由記述欄と参加者IDに氏名・メールアドレス等を入力しないでください．氏名が入った CSV は研究データとしてアクセスを制限し，実験日ごとに研究室の所定の場所にバックアップしてください．CSVに含まれるのは確定情報で，下書きは端末に保持されます．信頼できる実験用端末を使用し，画面ロックを設定してください．端末を離れる際は CSV のプレビューを閉じ，アプリからログアウトしてください．ブラウザのサイトデータ消去や端末初期化の前に，確定回答の同期と CSV バックアップを確認します．

## iPad Air 2 と検証

iPad Air 2 は Apple が案内する iPadOS 15.8 系を対象とします．OS を適用可能な最新版に更新し，通常のブラウズを使用してください．Firebase 13.3.0 は compat CDN バンドルの古いブラウザ向け構文修正を含みます．本番投入前に実機でタップ・ドラッグ，ソフトウェアキーボード，ホーム画面版の再起動，機内モードからの再同期，ファイルへの CSV 保存を確認してください．

### 検証結果

| 検証環境 | 結果 |
| --- | --- |
| PC の Chrome・Edge（横1024×690・タッチ模擬） | 3アンケート，VAS 端点と未操作50.0，確定前の下書き復元，回答修正，オフライン再起動，端末の書き込み失敗からの再試行，個人別・一括CSVのダウンロードを確認 |
| Node.js のロジック試験 | 5試験通過．JST，確定値と下書きの区別，キューの復元，競合処理，33列の順序・BOM・CSV引用処理・数式対策を確認 |
| Firestore Emulator | 2試験通過．指定 UID の読み取り・保存・更新，未認証・別 UID の拒否，氏名・不正フィールド・型・VAS値域の検証と，二クライアント間の同期・再送・競合・条件ごとの独立更新を確認 |

本番 `baseball-vas` でのログイン・データ書き込み，公開した Pages URL，iPad Air 2 の Safari と「ファイル」アプリは未検証です．

Node.js 22 以降でロジック試験を実行できます．Chrome または Edge が標準の場所にない場合は `VAS_BROWSER` に実行ファイルを指定します．

```powershell
node --test tests/data.test.cjs
node tests/browser.cjs
```

Firestore のテストには Firebase CLI，Java 21，Node の試験用パッケージを使用します．テストは `demo-baseball-vas` を使用し，実プロジェクトに書き込みません．

```powershell
npm install --no-save --package-lock=false firebase@13.3.0 @firebase/rules-unit-testing
firebase emulators:exec --only firestore --project demo-baseball-vas "node --test tests/rules.test.cjs tests/cloud.test.cjs"
```

公開後の二端末試験は，実参加者と区別できる検証用IDで行います．iPad から確定した回答が PC の「再同期」で読み込めること，PC の修正が iPad に届くこと，PC で氏名欄が空であることを確認します．次に iPad を機内モードにし，別条件を確定して CSV を保存し，再接続後に PC から確認します．同一条件を両方で修正して競合が表示されることを確認し，採用する回答を選択してください．

- [Firebase Web 設定](https://firebase.google.com/docs/web/setup)
- [Firebase のメール・パスワード認証](https://firebase.google.com/docs/auth/web/password-auth)
- [Firestore Security Rules](https://firebase.google.com/docs/firestore/security/get-started)
- [Firebase JavaScript SDK リリースノート](https://firebase.google.com/support/release-notes/js)
- [GitHub Pages の公開元の設定](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)
- [Apple の iPadOS 15 アップデート情報](https://support.apple.com/ja-jp/108049)
