(() => {
  if (window.RMHudShellLoaded) return;
  const script = document.currentScript;
  const siteRoot = new URL('./', script.src);
  const pages = [
    { path: 'index.html', key: 'home', number: '00', title: '课程首页', subtitle: '学习路线与内容索引' },
    { path: 'rotation_representations/', key: 'rotation_representations', number: '01', title: '旋转表示总览', subtitle: '矩阵、旋转矢量、四元数与奇异性对照' },
    { path: 'euler_rotation_theorem/', key: 'euler_rotation_theorem', number: '02', title: '欧拉旋转定理', subtitle: '任意三维旋转等价于绕定轴旋转' },
    { path: 'rotation_matrix/', key: 'rotation_matrix', number: '03', title: '旋转矩阵', subtitle: '基向量、正交约束与旋转次序' },
    { path: 'rotation_vector/', key: 'rotation_vector', number: '04', title: '旋转矢量', subtitle: '轴角、指数映射与 π 主值球' },
    { path: 'unit_quaternion/', key: 'unit_quaternion', number: '05', title: '单位四元数', subtitle: 'S³、双覆盖与姿态旋转' },
    { path: 'euler_angles/', key: 'euler_angles', number: '06', title: '欧拉角与万向锁', subtitle: '旋转次序、奇异点与速率放大' },
    { path: 'intrinsic_extrinsic/', key: 'intrinsic_extrinsic', number: '07', title: '内旋与外旋', subtitle: '随动自身轴与固定世界轴对照' },
    { path: 'mekf_replay/', key: 'mekf_replay', number: '08', title: 'MEKF 实测回放', subtitle: 'BMI088 实采与 6×6 协方差演进' },
  ];
  const pathname = window.location.pathname.replace(/\/index\.html$/, '/');
  const currentIndex = pages.findIndex(page => page.key !== 'home' && pathname.includes(`/${page.key}/`));
  if (currentIndex < 0) return;

  const style = document.createElement('style');
  style.textContent = `
    .course-nav-button { position: fixed; z-index: 10020; top: 12px; left: 13px; display: flex;
      align-items: center; gap: 7px; border: 1px solid rgba(95, 148, 148, 0.34); border-radius: 7px; padding: 7px 11px;
      background: rgba(15, 23, 27, 0.86); color: #dbe8e2; box-shadow: 0 5px 18px rgba(0, 0, 0, 0.42);
      font: 600 12px/1 "PingFang SC", "Microsoft YaHei", system-ui, sans-serif; cursor: pointer;
      backdrop-filter: blur(10px); }
    .course-nav-button:hover { background: rgba(24, 38, 43, 0.94); border-color: #6fe0d3; }
    .course-nav-button .bars { color: #6fe0d3; font-size: 15px; }
    .course-nav-overlay { position: fixed; z-index: 10030; inset: 0; visibility: hidden;
      background: rgba(6, 12, 14, 0.72); opacity: 0; transition: opacity .2s, visibility .2s; }
    .course-nav-overlay.open { visibility: visible; opacity: 1; }
    .course-nav-drawer { position: absolute; top: 0; bottom: 0; left: 0; display: flex;
      flex-direction: column; width: min(390px, 90vw); padding: 23px 18px 18px;
      background: #141c20; border-right: 1px solid #2b3c43; box-shadow: 18px 0 45px #0008;
      transform: translateX(-102%); transition: transform .24s ease; color: #e8f0ec;
      font-family: "PingFang SC", "Microsoft YaHei", system-ui, sans-serif; }
    .course-nav-overlay.open .course-nav-drawer { transform: translateX(0); }
    .course-nav-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px;
      padding: 0 4px 17px; border-bottom: 1px solid #3a4844; }
    .course-nav-head b { display: block; color: #f0f5f2; font-size: 18px; }
    .course-nav-head span { display: block; margin-top: 4px; color: #91aaa1; font-size: 11px; }
    .course-nav-close { border: 0; border-radius: 5px; padding: 5px 8px; background: #34423e;
      color: #dbe7e1; font-size: 17px; cursor: pointer; }
    .course-nav-list { flex: 1; overflow-y: auto; padding: 12px 0; }
    .course-nav-link { display: grid; grid-template-columns: 31px 1fr; gap: 9px; margin: 4px 0;
      padding: 9px 10px; border: 1px solid transparent; border-radius: 7px; color: #cddbd5;
      text-decoration: none; }
    .course-nav-link:hover { background: #293633; border-color: #40534d; }
    .course-nav-link.active { background: #283d38; border-color: #5b9b8f; }
    .course-nav-number { padding-top: 2px; color: #72d4c7; font: 650 11px/1.4 ui-monospace, monospace; }
    .course-nav-link b { display: block; color: #e7efeb; font-size: 13px; }
    .course-nav-link small { display: block; margin-top: 3px; color: #95aaa1; font-size: 10px; line-height: 1.45; }
    .course-nav-link.active b { color: #9ce7dc; }
    .course-nav-step { padding: 13px 4px 0; border-top: 1px solid #3a4844; }
    .course-nav-progress { margin-bottom: 9px; color: #91aaa1; font-size: 10px; }
    .course-nav-progress i { display: block; height: 3px; margin-top: 6px; border-radius: 2px;
      background: #33413d; overflow: hidden; }
    .course-nav-progress i::after { content: ""; display: block; width: var(--progress); height: 100%;
      background: #6ed0c3; }
    .course-nav-pager { display: grid; grid-template-columns: 1fr 1fr; gap: 7px; }
    .course-nav-pager a { padding: 8px 9px; border-radius: 5px; background: #2f3d39; color: #cfe0d9;
      text-decoration: none; font-size: 11px; line-height: 1.4; }
    .course-nav-pager a:last-child { text-align: right; }
    .course-nav-pager a.disabled { visibility: hidden; }
    @media (max-width: 780px) {
      .course-nav-button { top: 9px; left: 9px; padding: 6px 8px; }
      .course-nav-button .label { display: none; }
    }
  `;
  document.head.appendChild(style);

  const button = document.createElement('button');
  button.className = 'course-nav-button';
  button.type = 'button';
  button.setAttribute('aria-label', '打开课程目录');
  button.setAttribute('aria-expanded', 'false');
  button.innerHTML = '<span class="bars">☰</span><span class="label">课程目录</span>';

  const overlay = document.createElement('div');
  overlay.className = 'course-nav-overlay';
  overlay.innerHTML = `
    <nav class="course-nav-drawer" aria-label="三维旋转课程目录">
      <div class="course-nav-head"><div><b>三维旋转交互教程</b><span>从几何直觉到姿态表示</span></div>
        <button class="course-nav-close" type="button" aria-label="关闭课程目录">×</button></div>
      <div class="course-nav-list"></div>
      <div class="course-nav-step">
        <div class="course-nav-progress">专题 ${currentIndex} / ${pages.length - 1}<i style="--progress:${currentIndex / (pages.length - 1) * 100}%"></i></div>
        <div class="course-nav-pager"></div>
      </div>
    </nav>`;
  const list = overlay.querySelector('.course-nav-list');
  pages.forEach((page, index) => {
    const link = document.createElement('a');
    link.className = `course-nav-link${index === currentIndex ? ' active' : ''}`;
    link.href = new URL(page.path, siteRoot).href;
    if (index === currentIndex) link.setAttribute('aria-current', 'page');
    link.innerHTML = `<span class="course-nav-number">${page.number}</span><span><b>${page.title}</b><small>${page.subtitle}</small></span>`;
    list.appendChild(link);
  });
  const pager = overlay.querySelector('.course-nav-pager');
  const previous = pages[currentIndex - 1];
  const next = pages[currentIndex + 1];
  pager.innerHTML = `<a class="${previous ? '' : 'disabled'}" href="${previous ? new URL(previous.path, siteRoot).href : '#'}">← ${previous?.title || ''}</a>
    <a class="${next ? '' : 'disabled'}" href="${next ? new URL(next.path, siteRoot).href : '#'}">${next?.title || ''} →</a>`;

  function setOpen(open) {
    overlay.classList.toggle('open', open);
    button.setAttribute('aria-expanded', String(open));
    if (open) overlay.querySelector('.course-nav-close').focus();
  }
  button.addEventListener('click', () => setOpen(true));
  overlay.querySelector('.course-nav-close').addEventListener('click', () => setOpen(false));
  overlay.addEventListener('click', event => { if (event.target === overlay) setOpen(false); });
  document.addEventListener('keydown', event => { if (event.key === 'Escape') setOpen(false); });
  document.body.append(button, overlay);
})();
