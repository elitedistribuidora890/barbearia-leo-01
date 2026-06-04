// =====================================================
//  BARBEARIA AMÉRICO — APP.JS
//  Firebase Firestore + Auth + Dashboard em tempo real
// =====================================================

// ─── SERVIÇOS PADRÃO ───────────────────────────────
const SERVICOS_PADRAO = [
  { id: 'degrade',    nome: 'Corte Degradê',                  valor: 25 },
  { id: 'social',     nome: 'Social',                          valor: 25 },
  { id: 'navalhado',  nome: 'Navalhado',                       valor: 30 },
  { id: 'tesoura',    nome: 'Todo na Tesoura',                 valor: 35 },
  { id: 'infantil',   nome: 'Corte Infantil',                  valor: 30 },
  { id: 'barba',      nome: 'Barba Individual',                valor: 15 },
  { id: 'pezinho',    nome: 'Pezinho Individual',              valor: 10 },
  { id: 'sobrancelha',nome: 'Sobrancelha Individual',          valor: 10 },
  { id: 'combo1',     nome: 'Cabelo + Barba + Sobrancelha',    valor: 40 },
  { id: 'combo2',     nome: 'Navalhado + Barba + Sobrancelha', valor: 45 },
];

// Estado local
let SERVICOS = JSON.parse(localStorage.getItem('ba_servicos') || 'null') || SERVICOS_PADRAO;
let todasVendas = [];        // cache local
let unsubscribeFirestore = null;
let unsubscribeServicos = null;
let lastVendaId = null;
let appJaIniciado = false;

// ─── HELPERS ──────────────────────────────────────
const $ = id => document.getElementById(id);
const fmt = v => `R$ ${Number(v).toFixed(2).replace('.', ',')}`;
const slug = txt => txt
  .toLowerCase()
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/(^-|-$)/g, '') || `servico-${Date.now()}`;

function ordenarServicos(lista) {
  return [...lista].sort((a, b) => (a.criadoEm?.seconds || 0) - (b.criadoEm?.seconds || 0) || a.nome.localeCompare(b.nome));
}

function hoje() {
  const d = new Date();
  return d.toISOString().slice(0, 10); // YYYY-MM-DD
}

function mesAtual() {
  const d = new Date();
  return d.toISOString().slice(0, 7); // YYYY-MM
}

function dataFormatada(ts) {
  if (!ts) return '—';
  const d = ts.toDate ? ts.toDate() : new Date(ts);
  return d.toLocaleDateString('pt-BR');
}

function horaFormatada(ts) {
  if (!ts) return '—';
  const d = ts.toDate ? ts.toDate() : new Date(ts);
  return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

function showToast(msg, ok = true) {
  const t = $('toast');
  $('toast-icon').textContent = ok ? '✓' : '✕';
  $('toast-icon').style.color = ok ? 'var(--success)' : 'var(--danger)';
  $('toast-msg').textContent = msg;
  t.classList.remove('hidden');
  t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), 2800);
  setTimeout(() => t.classList.add('hidden'), 3200);
}

// ─── FIREBASE INIT ─────────────────────────────────
window.addEventListener('firebase-ready', () => {
  const { onAuthStateChanged } = window.__firebaseFns;
  const auth = window.__firebaseAuth;

  onAuthStateChanged(auth, user => {
    if (user) {
      $('login-screen').classList.add('hidden');
      $('app').classList.remove('hidden');
      iniciarApp();
    } else {
      $('login-screen').classList.remove('hidden');
      $('app').classList.add('hidden');
      if (unsubscribeFirestore) unsubscribeFirestore();
      if (unsubscribeServicos) unsubscribeServicos();
      appJaIniciado = false;
    }
  });
});

$('login-btn').addEventListener('click', async () => {
  const email = $('login-email').value.trim();
  const pass  = $('login-password').value;
  const errEl = $('login-error');

  errEl.classList.add('hidden');

  if (!email || !pass) {
    errEl.textContent = 'Preencha e-mail e senha.';
    errEl.classList.remove('hidden');
    return;
  }

  $('login-btn').textContent = 'Entrando…';
  $('login-btn').disabled = true;

  try {
    const { signInWithEmailAndPassword } = window.__firebaseFns;

    await Promise.race([
      signInWithEmailAndPassword(window.__firebaseAuth, email, pass),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error('timeout')), 12000)
      )
    ]);

  } catch (e) {
    console.error('Erro no login:', e);

    if (e.message === 'timeout') {
      errEl.textContent = 'Demorou demais para entrar. Verifique a internet e tente novamente.';
    } else if (e.code === 'auth/invalid-credential' || e.code === 'auth/wrong-password') {
      errEl.textContent = 'E-mail ou senha incorretos.';
    } else if (e.code === 'auth/network-request-failed') {
      errEl.textContent = 'Erro de internet. Verifique a conexão.';
    } else {
      errEl.textContent = 'Erro ao entrar. Tente novamente.';
    }

    errEl.classList.remove('hidden');
    $('login-btn').textContent = 'Entrar';
    $('login-btn').disabled = false;
  }
});

$('login-password').addEventListener('keydown', e => {
  if (e.key === 'Enter') $('login-btn').click();
});

// ─── LOGOUT ───────────────────────────────────────
function doLogout() {
  const { signOut } = window.__firebaseFns;
  signOut(window.__firebaseAuth);
}

$('logout-btn').addEventListener('click', doLogout);
$('logout-mobile').addEventListener('click', doLogout);

// ─── NAVEGAÇÃO ─────────────────────────────────────
document.querySelectorAll('.nav-item').forEach(btn => {
  btn.addEventListener('click', () => {
    const sec = btn.dataset.section;
    document.querySelectorAll('.nav-item').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.section').forEach(s => s.classList.remove('active'));
    btn.classList.add('active');
    $(`section-${sec}`).classList.add('active');
    closeSidebar();
  });
});

// ─── SIDEBAR MOBILE ────────────────────────────────
const overlay = document.createElement('div');
overlay.className = 'sidebar-overlay';
document.body.appendChild(overlay);

$('menu-toggle').addEventListener('click', () => {
  document.querySelector('.sidebar').classList.add('open');
  overlay.classList.add('show');
});

overlay.addEventListener('click', closeSidebar);

function closeSidebar() {
  document.querySelector('.sidebar').classList.remove('open');
  overlay.classList.remove('show');
}

// ─── INICIAR APP ──────────────────────────────────
function iniciarApp() {
  if (appJaIniciado) return;
  appJaIniciado = true;

  renderizarBotoes();
  renderizarConfiguracoes();
  $('today-badge').textContent = new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' });

  escutarServicos();
  escutarVendas();
  configurarFiltros();
  configurarExportacao();
  $('desfazer-btn').addEventListener('click', desfazerUltima);
  $('save-config').addEventListener('click', salvarConfiguracoes);
  $('add-service-btn').addEventListener('click', adicionarServico);
  $('new-service-value').addEventListener('keydown', e => { if (e.key === 'Enter') adicionarServico(); });
}

// ─── SERVIÇOS EM TEMPO REAL ─────────────────────────
async function escutarServicos() {
  const { collection, query, orderBy, onSnapshot, setDoc, doc, Timestamp } = window.__firebaseFns;
  const db = window.__firebaseDB;

  // Garante que os serviços padrão também fiquem no Firebase.
  for (const s of SERVICOS_PADRAO) {
    await setDoc(doc(db, 'servicos', s.id), {
      nome: s.nome,
      valor: s.valor,
      padrao: true,
      criadoEm: Timestamp.now(),
    }, { merge: true });
  }

  const q = query(collection(db, 'servicos'), orderBy('nome', 'asc'));
  unsubscribeServicos = onSnapshot(q, snap => {
    if (!snap.empty) {
      SERVICOS = ordenarServicos(snap.docs.map(d => ({ id: d.id, ...d.data() })));
      localStorage.setItem('ba_servicos', JSON.stringify(SERVICOS));
      renderizarBotoes();
      renderizarConfiguracoes();
    }
  }, err => {
    console.error('Erro ao carregar serviços:', err);
    showToast('Erro ao carregar serviços do Firebase.', false);
  });
}

// ─── BOTÕES DE SERVIÇO ─────────────────────────────
function renderizarBotoes() {
  const grid = $('services-grid');
  grid.innerHTML = '';

  SERVICOS.forEach(s => {
    const btn = document.createElement('button');
    btn.className = 'service-btn';
    btn.innerHTML = `
      <span class="service-btn-name">${s.nome}</span>
      <span class="service-btn-price">${fmt(s.valor)}</span>
    `;
    btn.addEventListener('click', () => registrarVenda(s));
    grid.appendChild(btn);
  });
}

// ─── REGISTRAR VENDA ──────────────────────────────
async function registrarVenda(servico) {
  const { collection, addDoc, Timestamp } = window.__firebaseFns;
  const db = window.__firebaseDB;

  try {
    const docRef = await addDoc(collection(db, 'vendas'), {
      servico: servico.nome,
      valor:   servico.valor,
      ts:      Timestamp.now(),
    });
    lastVendaId = docRef.id;
    showToast(`${servico.nome} — ${fmt(servico.valor)} registrado!`);
  } catch (e) {
    console.error(e);
    showToast('Erro ao registrar. Verifique o Firebase.', false);
  }
}

// ─── LISTENER TEMPO REAL ──────────────────────────
function escutarVendas() {
  const { collection, query, orderBy, onSnapshot } = window.__firebaseFns;
  const db = window.__firebaseDB;

  const q = query(collection(db, 'vendas'), orderBy('ts', 'desc'));

  unsubscribeFirestore = onSnapshot(q, snap => {
    todasVendas = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    atualizarDashboard();
    atualizarHistorico();
  }, err => {
    console.error('Firestore error:', err);
    showToast('Erro de conexão com Firebase.', false);
  });
}

// ─── DASHBOARD ────────────────────────────────────
function atualizarDashboard() {
  const diaHoje = hoje();
  const mesHoje = mesAtual();

  const vendaDia = todasVendas.filter(v => {
    const d = v.ts?.toDate ? v.ts.toDate() : new Date(v.ts);
    return d.toISOString().slice(0, 10) === diaHoje;
  });

  const vendaMes = todasVendas.filter(v => {
    const d = v.ts?.toDate ? v.ts.toDate() : new Date(v.ts);
    return d.toISOString().slice(0, 7) === mesHoje;
  });

  const somaValores = arr => arr.reduce((s, v) => s + (v.valor || 0), 0);

  $('stat-servicos-dia').textContent    = vendaDia.length;
  $('stat-faturamento-dia').textContent = fmt(somaValores(vendaDia));
  $('stat-servicos-mes').textContent    = vendaMes.length;
  $('stat-faturamento-mes').textContent = fmt(somaValores(vendaMes));

  // Mais vendido
  const contagem = {};
  todasVendas.forEach(v => {
    contagem[v.servico] = (contagem[v.servico] || 0) + 1;
  });

  let maisVendido = '—';
  if (Object.keys(contagem).length) {
    maisVendido = Object.entries(contagem).sort((a, b) => b[1] - a[1])[0][0];
  }
  $('stat-mais-vendido').textContent = maisVendido;

  // Últimas vendas (10)
  const recentes = todasVendas.slice(0, 10);
  const lista = $('recentes-list');

  if (!recentes.length) {
    lista.innerHTML = '<div class="empty-state">Nenhuma venda registrada ainda.</div>';
    return;
  }

  lista.innerHTML = recentes.map(v => `
    <div class="recente-item">
      <div>
        <div class="recente-nome">${v.servico}</div>
        <div class="recente-meta">${dataFormatada(v.ts)} · ${horaFormatada(v.ts)}</div>
      </div>
      <div class="recente-valor">${fmt(v.valor)}</div>
    </div>
  `).join('');
}

// ─── DESFAZER ÚLTIMA VENDA ────────────────────────
async function desfazerUltima() {
  if (!todasVendas.length) {
    showToast('Nenhuma venda para desfazer.', false);
    return;
  }

  const ultima = todasVendas[0];
  if (!confirm(`Desfazer: ${ultima.servico} — ${fmt(ultima.valor)}?`)) return;

  const { doc, deleteDoc } = window.__firebaseFns;
  const db = window.__firebaseDB;

  try {
    await deleteDoc(doc(db, 'vendas', ultima.id));
    lastVendaId = null;
    showToast('Última venda removida com sucesso.');
  } catch (e) {
    showToast('Erro ao desfazer venda.', false);
  }
}

// ─── HISTÓRICO ────────────────────────────────────
function configurarFiltros() {
  $('filter-dia').addEventListener('change', atualizarHistorico);
  $('filter-mes').addEventListener('change', () => {
    $('filter-dia').value = '';
    atualizarHistorico();
  });
  $('filter-clear').addEventListener('click', () => {
    $('filter-dia').value = '';
    $('filter-mes').value = '';
    atualizarHistorico();
  });
}

function atualizarHistorico() {
  const dia = $('filter-dia').value;
  const mes = $('filter-mes').value;

  let filtradas = [...todasVendas];

  if (dia) {
    filtradas = filtradas.filter(v => {
      const d = v.ts?.toDate ? v.ts.toDate() : new Date(v.ts);
      return d.toISOString().slice(0, 10) === dia;
    });
  } else if (mes) {
    filtradas = filtradas.filter(v => {
      const d = v.ts?.toDate ? v.ts.toDate() : new Date(v.ts);
      return d.toISOString().slice(0, 7) === mes;
    });
  }

  const total = filtradas.reduce((s, v) => s + (v.valor || 0), 0);
  $('historico-summary').innerHTML = filtradas.length
    ? `<strong>${filtradas.length}</strong> serviços · Total: <strong>${fmt(total)}</strong>`
    : '';

  const tbody = $('historico-tbody');

  if (!filtradas.length) {
    tbody.innerHTML = '<tr><td colspan="5" class="empty-state">Nenhum registro encontrado.</td></tr>';
    return;
  }

  tbody.innerHTML = filtradas.map(v => `
    <tr>
      <td>${v.servico}</td>
      <td class="td-valor">${fmt(v.valor)}</td>
      <td>${dataFormatada(v.ts)}</td>
      <td>${horaFormatada(v.ts)}</td>
      <td><button class="btn-del" onclick="excluirVenda('${v.id}', '${v.servico}')">✕ Excluir</button></td>
    </tr>
  `).join('');
}

async function excluirVenda(id, nome) {
  if (!confirm(`Excluir: ${nome}?`)) return;
  const { doc, deleteDoc } = window.__firebaseFns;
  try {
    await deleteDoc(doc(window.__firebaseDB, 'vendas', id));
    showToast('Venda excluída.');
  } catch (e) {
    showToast('Erro ao excluir.', false);
  }
}

window.excluirVenda = excluirVenda;

// ─── EXPORTAÇÃO ───────────────────────────────────
function configurarExportacao() {
  $('export-pdf').addEventListener('click', exportarPDF);
  $('export-excel').addEventListener('click', exportarExcel);
}

function dadosFiltrados() {
  const dia = $('filter-dia').value;
  const mes = $('filter-mes').value;
  let f = [...todasVendas];
  if (dia) {
    f = f.filter(v => { const d = v.ts?.toDate ? v.ts.toDate() : new Date(v.ts); return d.toISOString().slice(0, 10) === dia; });
  } else if (mes) {
    f = f.filter(v => { const d = v.ts?.toDate ? v.ts.toDate() : new Date(v.ts); return d.toISOString().slice(0, 7) === mes; });
  }
  return f;
}

function exportarPDF() {
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF();

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text('Barbearia Leal Importes — Histórico de Vendas', 14, 18);

  doc.setFontSize(10);
  doc.setFont('helvetica', 'normal');
  doc.text(`Gerado em: ${new Date().toLocaleString('pt-BR')}`, 14, 26);

  const dados = dadosFiltrados();
  const total = dados.reduce((s, v) => s + (v.valor || 0), 0);

  const rows = dados.map(v => [
    v.servico,
    fmt(v.valor),
    dataFormatada(v.ts),
    horaFormatada(v.ts),
  ]);

  doc.autoTable({
    head: [['Serviço', 'Valor', 'Data', 'Hora']],
    body: rows,
    startY: 32,
    styles: { fontSize: 9, cellPadding: 4 },
    headStyles: { fillColor: [40, 30, 10], textColor: [201, 168, 76] },
    alternateRowStyles: { fillColor: [245, 245, 240] },
    foot: [[`Total: ${dados.length} serviços`, fmt(total), '', '']],
    footStyles: { fillColor: [40, 30, 10], textColor: [201, 168, 76], fontStyle: 'bold' },
  });

  doc.save('barbearia-leal-importes-historico.pdf');
  showToast('PDF exportado com sucesso!');
}

function exportarExcel() {
  const dados = dadosFiltrados();
  const rows = dados.map(v => ({
    'Serviço':  v.servico,
    'Valor (R$)': v.valor,
    'Data':     dataFormatada(v.ts),
    'Hora':     horaFormatada(v.ts),
  }));

  const total = dados.reduce((s, v) => s + (v.valor || 0), 0);
  rows.push({ 'Serviço': 'TOTAL', 'Valor (R$)': total, 'Data': '', 'Hora': '' });

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows);
  ws['!cols'] = [{ wch: 36 }, { wch: 12 }, { wch: 14 }, { wch: 10 }];
  XLSX.utils.book_append_sheet(wb, ws, 'Histórico');
  XLSX.writeFile(wb, 'barbearia-americo-historico.xlsx');
  showToast('Excel exportado com sucesso!');
}

// ─── CONFIGURAÇÕES ────────────────────────────────
function renderizarConfiguracoes() {
  const list = $('config-list');
  list.innerHTML = SERVICOS.map(s => `
    <div class="config-item">
      <span class="config-item-name">${s.nome}</span>
      <input
        type="number"
        id="cfg-${s.id}"
        value="${s.valor}"
        min="0"
        step="0.5"
      />
      <button class="btn-del-service" onclick="excluirServico('${s.id}', '${s.nome.replace(/'/g, "\'")}')">Remover</button>
    </div>
  `).join('');
}

async function adicionarServico() {
  const nomeEl = $('new-service-name');
  const valorEl = $('new-service-value');
  const nome = nomeEl.value.trim();
  const valor = parseFloat(String(valorEl.value).replace(',', '.'));

  if (!nome || Number.isNaN(valor) || valor <= 0) {
    showToast('Informe nome e valor válido para o serviço.', false);
    return;
  }

  const { doc, setDoc, Timestamp } = window.__firebaseFns;
  const idBase = slug(nome);
  const id = SERVICOS.some(s => s.id === idBase) ? `${idBase}-${Date.now()}` : idBase;

  try {
    await setDoc(doc(window.__firebaseDB, 'servicos', id), {
      nome,
      valor,
      padrao: false,
      criadoEm: Timestamp.now(),
    });
    nomeEl.value = '';
    valorEl.value = '';
    showToast(`${nome} adicionado e salvo no Firebase.`);
  } catch (e) {
    console.error(e);
    showToast('Erro ao adicionar serviço no Firebase.', false);
  }
}

async function salvarConfiguracoes() {
  const { doc, setDoc, Timestamp } = window.__firebaseFns;

  try {
    const atualizados = SERVICOS.map(s => ({
      ...s,
      valor: parseFloat($(`cfg-${s.id}`).value) || s.valor,
    }));

    for (const s of atualizados) {
      await setDoc(doc(window.__firebaseDB, 'servicos', s.id), {
        nome: s.nome,
        valor: s.valor,
        padrao: !!s.padrao,
        criadoEm: s.criadoEm || Timestamp.now(),
      }, { merge: true });
    }

    SERVICOS = atualizados;
    localStorage.setItem('ba_servicos', JSON.stringify(SERVICOS));
    renderizarBotoes();

    const msg = $('config-msg');
    msg.classList.remove('hidden');
    msg.textContent = '✓ Configurações salvas no Firebase com sucesso!';
    setTimeout(() => msg.classList.add('hidden'), 3000);
  } catch (e) {
    console.error(e);
    showToast('Erro ao salvar configurações no Firebase.', false);
  }
}

async function excluirServico(id, nome) {
  if (!confirm(`Remover o serviço: ${nome}?`)) return;
  const { doc, deleteDoc } = window.__firebaseFns;
  try {
    await deleteDoc(doc(window.__firebaseDB, 'servicos', id));
    showToast('Serviço removido do Firebase.');
  } catch (e) {
    console.error(e);
    showToast('Erro ao remover serviço.', false);
  }
}

window.excluirServico = excluirServico;
