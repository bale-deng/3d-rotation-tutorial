// Official RoboMaster Design System — Studio HUD Shell
// Pure #000000 top navbar with direct topic links, clean #0087ee & #ffffff controls,
// tabbed collapsible right panel, and zero model/team clutter.

window.RMHudShellLoaded = true;

window.RMViewport = (() => {
  const PAGES = [
    { path: '../index.html', key: 'home', number: '00', short: '首页', title: '姿态与旋转讲解首页', subtitle: '三维旋转与姿态解算' },
    { path: '../rotation_representations/', key: 'rotation_representations', number: '01', short: '表示总览', title: '旋转表示总览', subtitle: '矩阵、旋转矢量、四元数与奇异性' },
    { path: '../euler_rotation_theorem/', key: 'euler_rotation_theorem', number: '02', short: '欧拉定理', title: '欧拉旋转定理', subtitle: '任意三维旋转等价于定轴旋转' },
    { path: '../rotation_matrix/', key: 'rotation_matrix', number: '03', short: '旋转矩阵', title: '旋转矩阵', subtitle: '基向量、正交约束与旋转次序' },
    { path: '../rotation_vector/', key: 'rotation_vector', number: '04', short: '旋转矢量', title: '旋转矢量', subtitle: '轴角、指数映射与 π 主值球' },
    { path: '../unit_quaternion/', key: 'unit_quaternion', number: '05', short: '四元数', title: '单位四元数', subtitle: 'S³、半角编码与双覆盖' },
    { path: '../euler_angles/', key: 'euler_angles', number: '06', short: '欧拉角', title: '欧拉角与万向锁', subtitle: '内禀 Z–Y′–X″ 与奇异性退化' },
    { path: '../intrinsic_extrinsic/', key: 'intrinsic_extrinsic', number: '07', short: '内旋外旋', title: '内旋与外旋', subtitle: '随动自身轴与固定世界轴对照' },
    { path: '../mekf_replay/', key: 'mekf_replay', number: '08', short: 'MEKF回放', title: 'MEKF 实测回放', subtitle: 'BMI088 实采与 6×6 协方差演进' },
  ];

  let cameraController = null;

  function currentPageIndex() {
    const pathname = window.location.pathname.replace(/\/index\.html$/, '/');
    const idx = PAGES.findIndex(p => p.key !== 'home' && pathname.includes(`/${p.key}/`));
    return idx >= 0 ? idx : 1;
  }

  function reorganizePanel() {
    const panel = document.getElementById('panel');
    if (!panel || panel.dataset.hudBuilt) return;
    panel.dataset.hudBuilt = '1';

    const titleEl = panel.querySelector('h1');
    const subEl = panel.querySelector('.subtitle');
    const controlPane = panel.querySelector('.hud-tab-pane[data-tab="control"]');
    const theoryPane = panel.querySelector('.hud-tab-pane[data-tab="theory"]');
    if (!controlPane || !theoryPane) return;

    const head = document.createElement('div');
    head.className = 'rm-panel-head';
    const titleWrap = document.createElement('div');
    if (titleEl) titleWrap.appendChild(titleEl);
    if (subEl) titleWrap.appendChild(subEl);

    const collapseBtn = document.createElement('button');
    collapseBtn.type = 'button';
    collapseBtn.className = 'rm-panel-close';
    collapseBtn.title = '收起控制面板';
    collapseBtn.textContent = '收起';
    collapseBtn.addEventListener('click', () => setPanelCollapsed(true));
    head.append(titleWrap, collapseBtn);

    const tabs = document.createElement('div');
    tabs.className = 'rm-tabs';
    tabs.innerHTML = `
      <button type="button" class="rm-tab-btn active" data-tab-btn="control">控制与遥测</button>
      <button type="button" class="rm-tab-btn" data-tab-btn="theory">原理与公式</button>
    `;

    const body = document.createElement('div');
    body.className = 'rm-panel-body';
    controlPane.classList.add('active');
    body.append(controlPane, theoryPane);

    panel.prepend(head, tabs, body);

    tabs.addEventListener('click', event => {
      const btn = event.target.closest('[data-tab-btn]');
      if (!btn) return;
      const target = btn.dataset.tabBtn;
      tabs.querySelectorAll('[data-tab-btn]').forEach(b => b.classList.toggle('active', b === btn));
      controlPane.classList.toggle('active', target === 'control');
      theoryPane.classList.toggle('active', target === 'theory');
    });
  }

  function setPanelCollapsed(collapsed) {
    document.body.classList.toggle('rm-panel-collapsed', collapsed);
    const toggleBtn = document.querySelector('.rm-hud-btn.panel-toggle');
    if (toggleBtn) {
      toggleBtn.classList.toggle('collapsed', collapsed);
      toggleBtn.textContent = collapsed ? '展开面板' : '控制面板';
    }
    window.dispatchEvent(new Event('resize'));
  }

  function init() {
    reorganizePanel();

    const pageIdx = currentPageIndex();
    const current = PAGES[pageIdx];

    const hint = document.getElementById('scene-hint') || document.getElementById('hint');
    if (hint) {
      hint.textContent = '左键拖拽旋转视角 · 滚轮缩放';
    }

    const navLinksHtml = PAGES.slice(1).map((p, i) => {
      const active = (i + 1) === pageIdx ? ' active' : '';
      return `<a class="rm-nav-link${active}" href="${p.path}">${p.short}</a>`;
    }).join('');

    const topbar = document.createElement('header');
    topbar.className = 'rm-topbar';
    topbar.innerHTML = `
      <div class="rm-top-left">
        <a class="rm-brand" href="../index.html" title="返回首页">
          <span class="rm-brand-mark">R</span>
          <span>ROBOMASTER</span>
        </a>
        <nav class="rm-nav-links" aria-label="专题导航">${navLinksHtml}</nav>
        <button type="button" class="rm-topic-btn" aria-expanded="false" aria-label="打开课程目录">
          <span>${current.number} · ${current.title}</span>
          <span>▾</span>
        </button>
      </div>
      <div class="rm-top-right">
        <button type="button" class="rm-hud-btn tags-btn active" data-action="tags">3D 标签</button>
        <div class="rm-seg-group rm-camera-group" data-group="camera" hidden>
          <button type="button" class="rm-hud-btn" data-cam="iso">等轴</button>
          <button type="button" class="rm-hud-btn" data-cam="top">俯视</button>
          <button type="button" class="rm-hud-btn" data-cam="front">前视</button>
          <button type="button" class="rm-hud-btn" data-cam="reset">重置</button>
        </div>
        <button type="button" class="rm-hud-btn panel-toggle" data-action="panel">控制面板</button>
      </div>
    `;

    // Mobile / narrow-viewport course drawer
    const overlay = document.createElement('div');
    overlay.className = 'rm-drawer-overlay';
    overlay.innerHTML = `
      <nav class="rm-drawer" aria-label="三维旋转课程目录">
        <div class="rm-drawer-head">
          <b>ROBOMASTER · 课程目录</b>
          <button type="button" class="rm-drawer-close" aria-label="关闭目录">×</button>
        </div>
        <div class="rm-drawer-list"></div>
      </nav>
    `;

    const listEl = overlay.querySelector('.rm-drawer-list');
    PAGES.forEach((p, idx) => {
      const a = document.createElement('a');
      a.className = `rm-drawer-link${idx === pageIdx ? ' active' : ''}`;
      a.href = p.path;
      a.innerHTML = `<span class="rm-drawer-num">${p.number}</span><span><b>${p.title}</b><small>${p.subtitle}</small></span>`;
      listEl.appendChild(a);
    });

    document.body.append(topbar, overlay);

    const topicBtn = topbar.querySelector('.rm-topic-btn');
    const setDrawer = open => {
      overlay.classList.toggle('open', open);
      topicBtn.setAttribute('aria-expanded', String(open));
    };
    topicBtn.addEventListener('click', () => setDrawer(true));
    overlay.querySelector('.rm-drawer-close').addEventListener('click', () => setDrawer(false));
    overlay.addEventListener('click', e => { if (e.target === overlay) setDrawer(false); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') setDrawer(false); });

    const camGroup = topbar.querySelector('[data-group="camera"]');
    if (cameraController) camGroup.hidden = false;

    camGroup.addEventListener('click', e => {
      const btn = e.target.closest('button');
      if (!btn || !cameraController) return;
      if (btn.dataset.cam === 'reset') cameraController.reset();
      else cameraController.setPreset(btn.dataset.cam);
    });

    const tagsBtn = topbar.querySelector('[data-action="tags"]');
    tagsBtn.addEventListener('click', () => {
      const hidden = document.body.classList.toggle('rm-tags-hidden');
      tagsBtn.classList.toggle('active', !hidden);
    });

    const panelBtn = topbar.querySelector('[data-action="panel"]');
    panelBtn.addEventListener('click', () => {
      setPanelCollapsed(!document.body.classList.contains('rm-panel-collapsed'));
    });

    if (window.innerWidth <= 820) {
      setPanelCollapsed(true);
    }
  }

  function registerCamera(controller) {
    cameraController = controller;
    const camGroup = document.querySelector('[data-group="camera"]');
    if (camGroup) camGroup.hidden = false;
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  return { registerCamera };
})();
