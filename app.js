// 状態管理
const state = {
  fileUrl: '',
  payer: 'おけい',
  items: []
};

// DOM要素
const gasUrlInput = document.getElementById('gasUrlInput');
const passcodeInput = document.getElementById('passcodeInput');
const settingsPanel = document.getElementById('settingsPanel');
const statusMsg = document.getElementById('statusMsg');
const editorSection = document.getElementById('editorSection');
const itemsList = document.getElementById('itemsList');
const receiptDate = document.getElementById('receiptDate');
const storeName = document.getElementById('storeName');
const receiptTotal = document.getElementById('receiptTotal');
const calcTotalEl = document.getElementById('calcTotal');
const diffBadge = document.getElementById('diffBadge');
const summaryMonth = document.getElementById('summaryMonth');

// 初期化
window.addEventListener('DOMContentLoaded', () => {
  gasUrlInput.value = localStorage.getItem('GAS_URL') || '';
  passcodeInput.value = localStorage.getItem('APP_PASSCODE') || '';

  // 未設定なら設定パネルを開く
  if (!gasUrlInput.value || !passcodeInput.value) {
    settingsPanel.classList.remove('hidden');
  }

  // 月別集計の初期値を今月に設定
  const now = new Date();
  summaryMonth.value = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
});

// 設定パネル開閉・保存
document.getElementById('toggleSettingsBtn').addEventListener('click', () => {
  settingsPanel.classList.toggle('hidden');
});

document.getElementById('saveSettingsBtn').addEventListener('click', () => {
  localStorage.setItem('GAS_URL', gasUrlInput.value.trim());
  localStorage.setItem('APP_PASSCODE', passcodeInput.value.trim());
  settingsPanel.classList.add('hidden');
  alert('設定を保存しました。');
});

// タブ切替
document.querySelectorAll('.tab').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
    document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById(btn.dataset.tab).classList.add('active');
  });
});

// 支払者トグル
document.querySelectorAll('[data-payer]').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-payer]').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    state.payer = btn.dataset.payer;
  });
});

// レシート画像選択 → 圧縮 → GASへ送信
document.getElementById('receiptInput').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;

  showStatus('画像を圧縮してGeminiで解析中...（数秒かかります）');
  editorSection.classList.add('hidden');

  try {
    const base64 = await compressImage(file, 1200, 0.75);
    const res = await postToGas({
      action: 'analyze',
      imageBase64: base64,
      mimeType: 'image/jpeg'
    });

    state.fileUrl = res.fileUrl;
    receiptDate.value = res.receipt.date;
    storeName.value = res.receipt.storeName;
    receiptTotal.value = res.receipt.totalAmount;
    state.items = res.receipt.items;

    renderItems();
    editorSection.classList.remove('hidden');
    showStatus(`解析完了！（本日の残り解析枠: ${res.remainingQuota}回）`);
  } catch (err) {
    showStatus('エラー: ' + err.message);
  } finally {
    e.target.value = '';
  }
});

// すべて折半にするボタン
document.getElementById('allSplitBtn').addEventListener('click', () => {
  state.items.forEach(item => { item.share = '折半'; });
  renderItems();
});

// 明細行を手動追加
document.getElementById('addItemBtn').addEventListener('click', () => {
  state.items.push({ name: '', amount: 0, share: '折半' });
  renderItems();
});

receiptTotal.addEventListener('input', updateTotalCheck);

// スプレッドシートへ一括保存
document.getElementById('saveReceiptBtn').addEventListener('click', async () => {
  const btn = document.getElementById('saveReceiptBtn');
  btn.disabled = true;
  btn.textContent = '保存中...';

  try {
    await postToGas({
      action: 'save',
      date: receiptDate.value,
      storeName: storeName.value,
      totalAmount: Number(receiptTotal.value) || 0,
      payer: state.payer,
      fileUrl: state.fileUrl,
      items: state.items
    });

    alert('スプレッドシートに保存しました！');
    editorSection.classList.add('hidden');
    statusMsg.classList.add('hidden');
  } catch (err) {
    alert('保存エラー: ' + err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = 'この内容で保存する';
  }
});

// 月別集計の読み込み
document.getElementById('loadSummaryBtn').addEventListener('click', async () => {
  const ym = summaryMonth.value;
  if (!ym) return;

  const btn = document.getElementById('loadSummaryBtn');
  btn.disabled = true;
  btn.textContent = '集計中...';

  try {
    const res = await postToGas({ action: 'summary', yearMonth: ym });
    document.getElementById('sumPaidA').textContent = `${res.paidA.toLocaleString()} 円`;
    document.getElementById('sumPaidB').textContent = `${res.paidB.toLocaleString()} 円`;
    document.getElementById('sumBurdenA').textContent = `${res.burdenA.toLocaleString()} 円`;
    document.getElementById('sumBurdenB').textContent = `${res.burdenB.toLocaleString()} 円`;
    document.getElementById('sumCount').textContent = res.receiptCount;

    const banner = document.getElementById('settlementBanner');
    if (res.diffA > 0) {
      banner.textContent = `精算: みちゃん → おけい へ ${res.diffA.toLocaleString()} 円`;
    } else if (res.diffA < 0) {
      banner.textContent = `精算: おけい → みちゃん へ ${Math.abs(res.diffA).toLocaleString()} 円`;
    } else {
      banner.textContent = '精算: 差額なし（0円）';
    }

    document.getElementById('summaryResult').classList.remove('hidden');
  } catch (err) {
    alert('集計エラー: ' + err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = '集計を読み込む';
  }
});

// 明細リスト描画
function renderItems() {
  itemsList.innerHTML = '';

  state.items.forEach((item, idx) => {
    const row = document.createElement('div');
    row.className = 'item-row';

    row.innerHTML = `
      <div class="item-top">
        <input type="text" class="item-name" value="${escapeHtml(item.name)}" placeholder="品目名" />
        <input type="number" class="item-amount" value="${item.amount}" />
        <button type="button" class="del-btn" title="削除">✕</button>
      </div>
      <div class="share-toggle">
        <button type="button" class="toggle-btn ${item.share === 'おけい' ? 'active' : ''}" data-share="おけい">おけい</button>
        <button type="button" class="toggle-btn ${item.share === 'みちゃん' ? 'active' : ''}" data-share="みちゃん">みちゃん</button>
        <button type="button" class="toggle-btn ${item.share === '折半' ? 'active' : ''}" data-share="折半">折半</button>
      </div>
    `;

    row.querySelector('.item-name').addEventListener('input', (e) => {
      state.items[idx].name = e.target.value;
    });
    row.querySelector('.item-amount').addEventListener('input', (e) => {
      state.items[idx].amount = Number(e.target.value) || 0;
      updateTotalCheck();
    });
    row.querySelector('.del-btn').addEventListener('click', () => {
      state.items.splice(idx, 1);
      renderItems();
    });
    row.querySelectorAll('[data-share]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.items[idx].share = btn.dataset.share;
        renderItems();
      });
    });

    itemsList.appendChild(row);
  });

  updateTotalCheck();
}

// 合計一致チェック
function updateTotalCheck() {
  const sum = state.items.reduce((acc, item) => acc + (Number(item.amount) || 0), 0);
  const target = Number(receiptTotal.value) || 0;
  const diff = sum - target;

  calcTotalEl.textContent = sum.toLocaleString();
  if (diff === 0) {
    diffBadge.textContent = '支払総額と一致';
    diffBadge.className = 'badge ok';
  } else {
    diffBadge.textContent = `差額 ${diff > 0 ? '+' : ''}${diff.toLocaleString()} 円`;
    diffBadge.className = 'badge warn';
  }
}

// GASへのPOST送信（CORSプリフライト回避のため text/plain を使用）
async function postToGas(payload) {
  const gasUrl = localStorage.getItem('GAS_URL');
  const passcode = localStorage.getItem('APP_PASSCODE');
  if (!gasUrl || !passcode) {
    throw new Error('右上の⚙️からGAS URLとパスコードを設定してください。');
  }

  const res = await fetch(gasUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain' },
    body: JSON.stringify({ ...payload, passcode })
  });

  const data = await res.json();
  if (data.status !== 'ok') {
    throw new Error(data.message || '処理に失敗しました。');
  }
  return data;
}

// Canvasによる画像リサイズ＆JPEG圧縮（長辺1200px・品質0.75）
function compressImage(file, maxEdge, quality) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('画像の読み込みに失敗しました。'));
    reader.onload = (e) => {
      const img = new Image();
      img.onerror = () => reject(new Error('画像のデコードに失敗しました。'));
      img.onload = () => {
        let { width, height } = img;
        if (width > height && width > maxEdge) {
          height = Math.round((height * maxEdge) / width);
          width = maxEdge;
        } else if (height >= width && height > maxEdge) {
          width = Math.round((width * maxEdge) / height);
          height = maxEdge;
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);

        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        resolve(dataUrl.split(',')[1]); // Base64本体のみ返す
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  });
}

function showStatus(text) {
  statusMsg.textContent = text;
  statusMsg.classList.remove('hidden');
}

function escapeHtml(str) {
  return String(str || '').replace(/[&<>"']/g, s => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[s]));
}
