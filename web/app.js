const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const motionOk = matchMedia("(prefers-reduced-motion: no-preference)").matches;

document.documentElement.classList.add("js");

/** Gọi onChange(true/false) mỗi khi phần tử vào hoặc ra khỏi màn hình. */
function watch(element, onChange) {
  new IntersectionObserver(([entry]) => onChange(entry.isIntersecting)).observe(element);
}

/** Chạy tick đều đặn, chỉ khi phần tử đang nhìn thấy. */
function every(element, ms, tick) {
  let timer;
  watch(element, (visible) => {
    clearInterval(timer);
    if (visible) timer = setInterval(tick, ms);
  });
}

// ---------------------------------------------------------------- hiệu ứng

const GLYPHS = "ABCDEFGHKMNPRSTXYZabcdefghkmnprstxyz0123456789";

function scramble(element, text) {
  cancelAnimationFrame(element.scrambleFrame);
  const start = performance.now();
  const step = (now) => {
    const done = Math.floor((now - start) / 28);
    element.textContent = [...text]
      .map((char, index) => (index < done || char === " " ? char : GLYPHS[(Math.random() * GLYPHS.length) | 0]))
      .join("");
    if (done < text.length) element.scrambleFrame = requestAnimationFrame(step);
  };
  element.scrambleFrame = requestAnimationFrame(step);
}

/** Tiêu đề trang chủ: tiếng Việt và bản tiếng Anh thay phiên nhau. */
function translateTitle() {
  const lines = $$("[data-translate]").map((element) => ({ element, texts: [element.textContent, element.dataset.en] }));
  if (!motionOk || lines.length === 0) return;
  let turn = 0;
  every($("h1"), 3500, () => {
    turn ^= 1;
    for (const { element, texts } of lines) scramble(element, texts[turn]);
  });
}

/** Từng từ sáng dần theo cuộn. */
function wordReveal() {
  if (!motionOk) return () => {};
  const blocks = $$("[data-words]").map((element) => {
    const text = element.textContent.trim();
    const from = element.dataset.highlight ? text.indexOf(element.dataset.highlight) : -1;
    const to = from + (element.dataset.highlight?.length ?? 0);
    let offset = 0;
    const words = text.split(" ").map((word) => {
      const span = document.createElement("span");
      span.className = "word";
      span.textContent = word;
      if (from >= 0 && offset >= from && offset < to) span.classList.add("is-highlight");
      offset += word.length + 1;
      return span;
    });
    element.replaceChildren(...words.flatMap((span) => [span, " "]));
    return { element, words };
  });
  return () => {
    for (const { element, words } of blocks) {
      const { top, height } = element.getBoundingClientRect();
      const lit = Math.ceil(((innerHeight * 0.92 - top) / (height + innerHeight * 0.3)) * words.length);
      words.forEach((word, index) => word.classList.toggle("is-lit", index < lit));
    }
  };
}

function scrollEffects() {
  const light = wordReveal();
  const bar = $(".progress");
  let queued = false;
  const update = () => {
    queued = false;
    const room = document.documentElement.scrollHeight - innerHeight;
    bar.style.transform = `scaleX(${room > 0 ? scrollY / room : 0})`;
    light();
  };
  const queue = () => {
    if (!queued) requestAnimationFrame(update);
    queued = true;
  };
  addEventListener("scroll", queue, { passive: true });
  addEventListener("resize", queue);
  update();
}

function reveals() {
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add("is-shown");
      observer.unobserve(entry.target);
    }
  });
  for (const element of $$("[data-reveal]")) observer.observe(element);
}

/** Dòng terminal hiện lần lượt khi cuộn tới. */
function typedTerminals() {
  if (!motionOk) return;
  for (const terminal of $$("[data-type]")) {
    const lines = $$("li", terminal);
    lines.forEach((line) => line.classList.add("is-pending"));
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        lines.forEach((line, index) => setTimeout(() => line.classList.remove("is-pending"), index * 350));
      },
      { threshold: 0.5 },
    );
    observer.observe(terminal);
  }
}

function countUps() {
  if (!motionOk) return;
  for (const figure of $$("[data-count]")) {
    const target = Number(figure.dataset.count);
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      const start = performance.now();
      const step = (now) => {
        const progress = Math.min(1, (now - start) / 900);
        figure.textContent = Math.round(target * progress);
        if (progress < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
    observer.observe(figure);
  }
}

function spotlight() {
  for (const cell of $$(".features li")) {
    cell.addEventListener("pointermove", (event) => {
      const box = cell.getBoundingClientRect();
      cell.style.setProperty("--x", `${event.clientX - box.left}px`);
      cell.style.setProperty("--y", `${event.clientY - box.top}px`);
    });
  }
}

// ---------------------------------------------------------------- số dư

const level = (percent) => (percent >= 90 ? "error" : percent >= 70 ? "warn" : "ok");

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** Một thẻ tài khoản; paint() cập nhật tại chỗ để thanh chạy mượt. */
function accountCard(name) {
  const card = element("div", "account");
  const head = element("div", "account-name");
  const title = element("span");
  const state = element("span", "account-state");
  head.append(title, state);
  const meters = ["Cr", "Day", "Mo"].map((label) => {
    const meter = element("div", "meter");
    const value = element("b");
    meter.append(element("span", "", label), element("i"), value);
    return { meter, value };
  });
  card.append(head, ...meters.map(({ meter }) => meter));
  return {
    card,
    paint({ usage, active, parked, status }) {
      card.classList.toggle("is-active", active);
      card.classList.toggle("is-parked", parked);
      title.textContent = `${active ? "→ " : ""}${name}`;
      state.textContent = status;
      meters.forEach(({ meter, value }, index) => {
        const percent = Math.round(usage[index]);
        meter.dataset.level = level(percent);
        meter.style.setProperty("--value", `${percent}%`);
        value.textContent = `${percent}%`;
      });
    },
  };
}

/** Tấm kính đầu trang: key #1 đầy dần, cạn thì dấu → chuyển sang key #2. */
function heroSample() {
  const root = $("#hero-sample");
  const note = $(".glass-note", root);
  const toggle = $(".icon-btn", root);
  const cards = ["#1/2 lyber_…x3Lp", "#2/2 lyber_…h2Kd"].map(accountCard);
  $(".accounts", root).append(...cards.map(({ card }) => card));

  const frames = [
    [[41, 22, 55], [0, 6, 15]],
    [[68, 27, 58], [0, 6, 15]],
    [[86, 31, 61], [0, 6, 15]],
    [[100, 35, 63], [0, 6, 15]],
    [[100, 35, 63], [24, 10, 18]],
    [[100, 35, 63], [52, 15, 22]],
  ];
  let step = 1;
  let paused = !motionOk;

  const draw = () => {
    const parked = frames[step][0][0] >= 100;
    cards[0].paint({ usage: frames[step][0], active: !parked, parked, status: parked ? "hết credit" : "đang dùng" });
    cards[1].paint({ usage: frames[step][1], active: parked, parked: false, status: parked ? "đang dùng" : "sẵn sàng" });
    note.textContent = parked
      ? "Key #1 hết credit. Request tiếp theo đi bằng key #2."
      : "Request đang đi bằng key #1. Key #2 đứng chờ.";
    toggle.setAttribute("aria-pressed", String(paused));
    toggle.setAttribute("aria-label", paused ? "Chạy dữ liệu mẫu" : "Tạm dừng dữ liệu mẫu");
  };
  toggle.addEventListener("click", () => {
    paused = !paused;
    draw();
  });
  draw();
  every(root, 2200, () => {
    if (paused) return;
    step = (step + 1) % frames.length;
    draw();
  });
}

/** Giả lập failover: ba key, người xem tự làm cạn từng key. */
function failoverConsole() {
  const root = $("#console");
  const log = $(".console-log ol", root);
  const toggle = $('[data-action="toggle"]', root);
  const names = ["#1/3 lyber_…x3Lp", "#2/3 lyber_…h2Kd", "#3/3 lyber_…8sWn"];
  const initial = [
    { usage: [34, 21, 48], reset: "16:00" },
    { usage: [12, 9, 30], reset: "17:30" },
    { usage: [3, 4, 11], reset: "18:45" },
  ];
  let keys;
  let request;
  let paused = !motionOk;

  const cards = names.map((name, index) => {
    const view = accountCard(name);
    const drain = element("button", "btn btn-secondary btn-sm", "Làm cạn credit");
    drain.type = "button";
    drain.addEventListener("click", () => {
      keys[index].usage[0] = 100;
      park(index);
    });
    view.card.append(drain);
    $(".keys", root).append(view.card);
    return { ...view, drain };
  });

  const active = () => keys.findIndex((key) => !key.parked);

  function write(text, kind = "") {
    log.append(element("li", kind, text));
    while (log.children.length > 40) log.firstElementChild.remove();
    log.scrollTop = log.scrollHeight;
  }

  function draw() {
    const current = active();
    keys.forEach((key, index) => {
      cards[index].paint({
        usage: key.usage,
        active: index === current,
        parked: key.parked,
        status: key.parked ? "hết credit" : index === current ? "đang dùng" : "sẵn sàng",
      });
      cards[index].drain.disabled = key.parked;
    });
    toggle.textContent = paused ? "Chạy tiếp" : "Tạm dừng";
  }

  function park(index) {
    keys[index].parked = true;
    write(`key #${index + 1} hết credit, tạm gác tới khi nạp thêm USDC`, "is-alert");
    const next = active();
    if (next >= 0) {
      write(`omp chọn key #${next + 1} cho request tiếp theo`, "is-note");
    } else {
      write("cả 3 key đã hết credit. Nạp thêm USDC để dùng tiếp", "is-alert");
    }
    draw();
  }

  function send() {
    const index = active();
    if (index < 0) return;
    request += 1;
    const key = keys[index];
    key.usage[0] = Math.min(100, key.usage[0] + 9);
    key.usage[1] = Math.min(99, key.usage[1] + 2);
    key.usage[2] = Math.min(99, key.usage[2] + 1);
    write(`request ${request} → key #${index + 1}  200 OK`);
    if (key.usage[0] >= 100) park(index);
    else draw();
  }

  function reset() {
    keys = initial.map(({ usage, reset: at }) => ({ usage: [...usage], reset: at, parked: false }));
    request = 0;
    log.replaceChildren();
    write("phiên mới: 3 key, key #1 đang dùng", "is-note");
    draw();
  }

  toggle.addEventListener("click", () => {
    paused = !paused;
    draw();
  });
  $('[data-action="reset"]', root).addEventListener("click", reset);
  reset();
  every(root, 1600, () => {
    if (!paused) send();
  });
}

// ---------------------------------------------------------------- điều khiển

function commandTabs() {
  const tabs = $$('[role="tab"]');
  const select = (chosen) => {
    for (const tab of tabs) {
      const isChosen = tab === chosen;
      tab.setAttribute("aria-selected", String(isChosen));
      tab.tabIndex = isChosen ? 0 : -1;
      document.getElementById(tab.getAttribute("aria-controls")).hidden = !isChosen;
    }
  };
  tabs.forEach((tab, index) => {
    tab.addEventListener("click", () => select(tab));
    tab.addEventListener("keydown", (event) => {
      const move = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
      if (!move) return;
      event.preventDefault();
      const next = tabs[(index + move + tabs.length) % tabs.length];
      select(next);
      next.focus();
    });
  });
}

function copyButtons() {
  for (const button of $$("[data-copy]")) {
    button.addEventListener("click", async () => {
      const source = $(button.dataset.copy);
      let label = "Đã chép";
      try {
        await navigator.clipboard.writeText(source.textContent);
      } catch {
        // Trình duyệt chặn clipboard: bôi đen sẵn để người dùng chép tay.
        getSelection().selectAllChildren(source);
        label = "Nhấn ⌘C";
      }
      button.textContent = label;
      setTimeout(() => (button.textContent = "Chép"), 1600);
    });
  }
}

function mobileMenu() {
  const menu = $(".menu");
  menu.addEventListener("click", (event) => {
    if (event.target.closest("a")) menu.open = false;
  });
}

function marquee() {
  const list = $(".marquee ul");
  for (const item of [...list.children]) {
    const copy = item.cloneNode(true);
    copy.setAttribute("aria-hidden", "true");
    list.append(copy);
  }
}

// ---------------------------------------------------------------- lưới chấm WebGL

const COLORS = `
const vec3 ACCENT_HOVER = vec3(0.435, 0.545, 1.0);
const vec3 ACCENT_FG = vec3(0.624, 0.780, 1.0);
const vec3 SOURCE = vec3(0.50, 0.56, 0.68);
const vec3 HEAD = vec3(0.88, 0.92, 1.0);
`;

const FRAGMENT_SHADER = `
precision mediump float;
varying vec3 v_color;
varying float v_alpha;
void main() {
  float alpha = v_alpha * smoothstep(0.5, 0.32, length(gl_PointCoord - 0.5));
  gl_FragColor = vec4(v_color * alpha, alpha);
}`;

function grid(columns, rows) {
  const cells = new Float32Array(columns * rows * 2);
  for (let index = 0; index < columns * rows; index++) {
    cells[index * 2] = (index % columns) / (columns - 1);
    cells[index * 2 + 1] = Math.floor(index / columns) / (rows - 1);
  }
  return cells;
}

const SCENES = {
  // Lưới dạng sóng; vạch phát quét qua đổi phần "chưa dùng" sang màu nhấn như một số dư đầy dần.
  terrain: {
    columns: 260,
    rows: 110,
    dotScale: 0.021,
    vertex: `${COLORS}
attribute vec2 a_cell;
uniform float u_time, u_aspect, u_dot;
uniform vec2 u_pointer;
varying vec3 v_color;
varying float v_alpha;
void main() {
  float x = (a_cell.x - 0.5) * 13.0;
  float z = a_cell.y * 7.0;
  float waves = 0.5 + 0.5 * sin(x * 4.2 + u_time * 0.5) * sin(x * 1.7 - u_time * 0.3);
  float centre = exp(-pow((x - 1.1) / 3.0, 2.0));
  float ridge = exp(-pow((z - 3.4) / 1.25, 2.0));
  float y = 2.3 * waves * centre * ridge + 0.1 * sin(x * 1.5 + z * 1.8 + u_time * 0.4);
  vec2 tilt = clamp(u_pointer, -1.0, 1.0);
  vec3 p = vec3(x, y, z) - vec3(tilt.x * 0.55, 1.75 + tilt.y * 0.3, -3.3);
  float c = cos(0.17), s = sin(0.17);
  vec3 view = vec3(p.x, c * p.y + s * p.z, c * p.z - s * p.y);
  gl_Position = vec4(view.x * 1.75 / max(u_aspect, 0.8), view.y * 1.75 + view.z * 0.08, 0.0, view.z);
  gl_PointSize = u_dot * (0.75 + 0.5 * y) / view.z;
  float cycle = mod(u_time * 0.8 + 3.0, 18.0);
  float head = cycle - 6.5;
  float used = smoothstep(0.15, -0.15, x - head) * (1.0 - smoothstep(16.0, 18.0, cycle));
  float glow = exp(-pow((x - head) * 5.0, 2.0));
  v_color = mix(mix(SOURCE, ACCENT_HOVER, used), HEAD, glow * 0.9);
  v_alpha = (0.25 + 0.75 * clamp(y / 1.6, 0.0, 1.0) + glow * 0.3) * smoothstep(7.0, 4.2, z);
}`,
  },
  globe: {
    columns: 130,
    rows: 70,
    dotScale: 0.008,
    vertex: `${COLORS}
attribute vec2 a_cell;
uniform float u_time, u_aspect, u_dot;
uniform vec2 u_pointer;
varying vec3 v_color;
varying float v_alpha;
void main() {
  float lon = a_cell.x * 6.2831853 + u_time * 0.12 + u_pointer.x * 0.4;
  float lat = (a_cell.y - 0.5) * 3.1415926;
  vec3 p = vec3(cos(lat) * sin(lon), sin(lat), cos(lat) * cos(lon));
  float c = cos(0.45), s = sin(0.45);
  p = vec3(p.x, c * p.y - s * p.z, s * p.y + c * p.z);
  float radius = 1.35;
  gl_Position = vec4(p.x * radius / max(u_aspect, 0.9), p.y * radius - 1.15, 0.0, 1.0);
  gl_PointSize = u_dot * (1.0 + p.z * 0.5);
  float band = exp(-pow((p.y - sin(u_time * 0.5)) * 6.0, 2.0));
  v_color = mix(ACCENT_FG, HEAD, band);
  v_alpha = 0.08 + 0.6 * smoothstep(-0.2, 1.0, p.z) + 0.25 * band;
}`,
  },
};

/** Trình duyệt không có WebGL thì canvas để trống. */
function pointCanvas(canvas) {
  const gl = canvas.getContext("webgl", { antialias: false, powerPreference: "low-power" });
  if (!gl) return;
  const scene = SCENES[canvas.dataset.scene];
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, scene.vertex], [gl.FRAGMENT_SHADER, FRAGMENT_SHADER]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.warn(`shader ${canvas.dataset.scene}: ${gl.getProgramInfoLog(program)}`);
    return;
  }
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, grid(scene.columns, scene.rows), gl.STATIC_DRAW);
  const cell = gl.getAttribLocation(program, "a_cell");
  gl.enableVertexAttribArray(cell);
  gl.vertexAttribPointer(cell, 2, gl.FLOAT, false, 0, 0);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  const uniform = (name) => gl.getUniformLocation(program, name);
  const uniforms = { time: uniform("u_time"), aspect: uniform("u_aspect"), dot: uniform("u_dot"), pointer: uniform("u_pointer") };
  const target = { x: 0, y: 0 };
  const current = { x: 0, y: 0 };
  let elapsed = motionOk ? 0 : 8;
  let frame = 0;
  let previous = 0;

  const draw = () => {
    gl.uniform1f(uniforms.time, elapsed);
    gl.uniform2f(uniforms.pointer, current.x, current.y);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.POINTS, 0, scene.columns * scene.rows);
  };
  const animate = (now) => {
    // Khung đầu sau khi tạm dừng không được nhảy thời gian.
    elapsed += previous ? Math.min((now - previous) / 1000, 0.1) : 0;
    previous = now;
    current.x += (target.x - current.x) * 0.08;
    current.y += (target.y - current.y) * 0.08;
    draw();
    frame = requestAnimationFrame(animate);
  };

  new ResizeObserver(() => {
    const ratio = Math.min(devicePixelRatio, 2);
    canvas.width = Math.round(canvas.clientWidth * ratio);
    canvas.height = Math.round(canvas.clientHeight * ratio);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform1f(uniforms.aspect, canvas.width / canvas.height);
    gl.uniform1f(uniforms.dot, canvas.height * scene.dotScale);
    draw();
  }).observe(canvas);

  if (!motionOk) return;
  watch(canvas, (visible) => {
    cancelAnimationFrame(frame);
    previous = 0;
    if (visible) frame = requestAnimationFrame(animate);
  });
  addEventListener(
    "pointermove",
    (event) => {
      const box = canvas.getBoundingClientRect();
      target.x = Math.max(-1, Math.min(1, ((event.clientX - box.left) / box.width) * 2 - 1));
      target.y = Math.max(-1, Math.min(1, 1 - ((event.clientY - box.top) / box.height) * 2));
    },
    { passive: true },
  );
}

marquee();
heroSample();
failoverConsole();
commandTabs();
copyButtons();
mobileMenu();
spotlight();
translateTitle();
scrollEffects();
reveals();
typedTerminals();
countUps();
$$("canvas[data-scene]").forEach(pointCanvas);
