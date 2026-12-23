// 状態管理
const state = {
  fileUrl: '',
  payer: 'おけい',
  items: [],
  isManual: false,
  totalManuallyEdited: false,
  unsettledCount: 0,
  diffA: 0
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
const summaryStatus = document.getElementById('summaryStatus');

// 初期化
window.addEventListener('DOMContentLoaded', () => {
  gasUrlInput.value = localStorage.getItem('GAS_URL') || '';
  passcodeInput.value = localStorage.getItem('APP_PASSCODE') || '';

  // 未設定なら設定パネルを開く
  if (!gasUrlInput.value || !passcodeInput.value) {
    settingsPanel.classList.remove('hidden');
  }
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

// タブ切替（「清算」タブを開いたときに自動読み込み）
document.querySelectorAll('.tab').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
    document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById(btn.dataset.tab).classList.add('active');

    if (btn.dataset.tab === 'summaryTab' && localStorage.getItem('GAS_URL') && localStorage.getItem('APP_PASSCODE')) {
      loadSummary();
    }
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

// レシート画像選択・撮影 → 圧縮 → GASへ送信
async function handleReceiptChange(e) {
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
    state.isManual = false;
    state.totalManuallyEdited = true;
    receiptDate.value = res.receipt.date;
    storeName.value = res.receipt.storeName;
    receiptTotal.value = res.receipt.totalAmount;
    state.items = res.receipt.items;

    renderItems();
    editorSection.classList.remove('hidden');
    showStatus('解析完了！');
  } catch (err) {
    showStatus('エラー: ' + err.message);
  } finally {
    e.target.value = '';
  }
}

document.getElementById('cameraInput').addEventListener('change', handleReceiptChange);
document.getElementById('fileInput').addEventListener('change', handleReceiptChange);

// 手動入力モードを開始（レシート画像なし）
document.getElementById('manualEntryBtn').addEventListener('click', () => {
  state.fileUrl = '';
  state.isManual = true;
  state.totalManuallyEdited = false;
  receiptDate.value = getTodayLocalDate();
  storeName.value = '';
  receiptTotal.value = '';
  state.items = [{ name: '', amount: '', share: '折半' }];

  renderItems();
  editorSection.classList.remove('hidden');
  showStatus('手動入力モードです（レシート画像なしで保存できます）');
  editorSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
});

// すべて折半にするボタン
document.getElementById('allSplitBtn').addEventListener('click', () => {
  state.items.forEach(item => { item.share = '折半'; });
  renderItems();
});

// 明細行を手動追加
document.getElementById('addItemBtn').addEventListener('click', () => {
  state.items.push({ name: '', amount: '', share: '折半' });
  renderItems();
});

receiptTotal.addEventListener('input', () => {
  state.totalManuallyEdited = true;
  updateTotalCheck();
});

// スプレッドシートへ一括保存
document.getElementById('saveReceiptBtn').addEventListener('click', async () => {
  const validItems = state.items
    .filter(item => String(item.name || '').trim() !== '' || (Number(item.amount) || 0) !== 0)
    .map(item => ({
      name: String(item.name || '').trim() || '不明な品目',
      amount: Number(item.amount) || 0,
      share: item.share || '折半'
    }));

  if (validItems.length === 0) {
    alert('品目名または金額を1件以上入力してください。');
    return;
  }

  const btn = document.getElementById('saveReceiptBtn');
  btn.disabled = true;
  btn.textContent = '保存中...';

  try {
    await postToGas({
      action: 'save',
      date: receiptDate.value || getTodayLocalDate(),
      storeName: storeName.value.trim() || (state.isManual ? '手動入力' : ''),
      totalAmount: Number(receiptTotal.value) || 0,
      payer: state.payer,
      fileUrl: state.fileUrl,
      items: validItems
    });

    alert('スプレッドシートに保存しました！');
    state.fileUrl = '';
    state.items = [];
    state.isManual = false;
    state.totalManuallyEdited = false;
    editorSection.classList.add('hidden');
    statusMsg.classList.add('hidden');
  } catch (err) {
    alert('保存エラー: ' + err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = 'この内容で保存する';
  }
});

// 現在の未清算分を読み込む
document.getElementById('loadSummaryBtn').addEventListener('click', loadSummary);

async function loadSummary() {
  const loadBtn = document.getElementById('loadSummaryBtn');
  const settleBtn = document.getElementById('settleBtn');
  loadBtn.disabled = true;
  loadBtn.textContent = '読込中...';
  settleBtn.disabled = true;
  summaryStatus.classList.add('hidden');

  try {
    const res = await postToGas({ action: 'summary' });
    state.unsettledCount = res.receiptCount;
    state.diffA = res.diffA;

    document.getElementById('sumPaidA').textContent = `${res.paidA.toLocaleString()} 円`;
    document.getElementById('sumPaidB').textContent = `${res.paidB.toLocaleString()} 円`;
    document.getElementById('sumCount').textContent = res.receiptCount;

    const lastSettledRow = document.getElementById('lastSettledRow');
    if (res.lastSettledAt) {
      document.getElementById('lastSettledAt').textContent = res.lastSettledAt.slice(0, 16);
      lastSettledRow.classList.remove('hidden');
    } else {
      lastSettledRow.classList.add('hidden');
    }

    const banner = document.getElementById('settlementBanner');
    if (res.diffA > 0) {
      banner.textContent = `清算: みちゃん → おけい へ ${res.diffA.toLocaleString()} 円`;
      banner.classList.remove('settled');
    } else if (res.diffA < 0) {
      banner.textContent = `清算: おけい → みちゃん へ ${Math.abs(res.diffA).toLocaleString()} 円`;
      banner.classList.remove('settled');
    } else {
      banner.textContent = '清算: 差額なし（0円）';
      banner.classList.add('settled');
    }

    document.getElementById('summaryResult').classList.remove('hidden');
  } catch (err) {
    summaryStatus.textContent = 'エラー: ' + err.message;
    summaryStatus.classList.remove('hidden');
  } finally {
    loadBtn.disabled = false;
    loadBtn.textContent = '再読み込み';
    settleBtn.disabled = state.unsettledCount === 0;
  }
}

// 清算済みにしてリセット
document.getElementById('settleBtn').addEventListener('click', async () => {
  if (state.unsettledCount === 0) return;

  let detailLine = '差額なし（0円）';
  if (state.diffA > 0) {
    detailLine = `みちゃん → おけい へ ${state.diffA.toLocaleString()} 円`;
  } else if (state.diffA < 0) {
    detailLine = `おけい → みちゃん へ ${Math.abs(state.diffA).toLocaleString()} 円`;
  }

  const ok = confirm(
    `未清算のレシート（${state.unsettledCount}枚）を清算済みにしますか？\n` +
    `対象清算額: ${detailLine}\n\n` +
    `※押すと現在の清算額と立て替え支払額が0円にリセットされます。`
  );
  if (!ok) return;

  const btn = document.getElementById('settleBtn');
  btn.disabled = true;
  btn.textContent = '清算処理中...';

  try {
    const res = await postToGas({ action: 'settle' });
    if (res.settledCount > 0) {
      alert(`${res.settledCount}枚のレシートを清算済みにしました！`);
    } else {
      alert('未清算のレシートはありませんでした。');
    }
    await loadSummary();
  } catch (err) {
    alert('清算エラー: ' + err.message);
  } finally {
    btn.textContent = '清算済みにする';
    btn.disabled = state.unsettledCount === 0;
  }
});

// 明細リスト描画
function renderItems() {
  itemsList.innerHTML = '';

  state.items.forEach((item, idx) => {
    const row = document.createElement('div');
    row.className = 'item-row';
    const amountVal = item.amount === '' || item.amount === null || item.amount === undefined ? '' : item.amount;

    row.innerHTML = `
      <div class="item-top">
        <input type="text" class="item-name" value="${escapeHtml(item.name)}" placeholder="品目名" />
        <input type="number" class="item-amount" value="${amountVal}" placeholder="金額" />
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
      state.items[idx].amount = e.target.value === '' ? '' : Number(e.target.value);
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

  // 手動入力かつ総額を手で書き換えていない間は、明細合計を自動で支払総額へ反映
  if (state.isManual && !state.totalManuallyEdited) {
    receiptTotal.value = sum !== 0 ? sum : '';
  }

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

function getTodayLocalDate() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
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
