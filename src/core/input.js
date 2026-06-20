// src/core/input.js —— 键鼠输入（浏览器）。提供按下/刚按下/刚松开 + 鼠标屏幕坐标。
// 玩法键位见 docs/00-game-concept.md §4。

export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.keys = new Set();         // 当前按下
    this.justPressed = new Set();  // 本逻辑帧刚按下
    this.justReleased = new Set();
    this.mouse = { x: 0, y: 0, sx: 0, sy: 0 }; // 逻辑坐标 + 屏幕坐标
    this.mouseDown = false;
    this.mouseJustDown = false;
    this.rightDown = false;
    this._scale = 1;
    this._offX = 0;
    this._offY = 0;
    this._bind();
  }

  // 由渲染层告知 canvas 的缩放与留白，用于把屏幕坐标转为逻辑坐标
  setViewport(scale, offX, offY) {
    this._scale = scale || 1;
    this._offX = offX || 0;
    this._offY = offY || 0;
  }

  _bind() {
    const code = (e) => e.code || e.key;
    window.addEventListener('keydown', (e) => {
      const c = code(e);
      if (!this.keys.has(c)) this.justPressed.add(c);
      this.keys.add(c);
      // 阻止空格/方向键滚动页面
      if (['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(c)) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => {
      const c = code(e);
      this.keys.delete(c);
      this.justReleased.add(c);
    });
    window.addEventListener('blur', () => this.keys.clear());

    const updateMouse = (e) => {
      const rect = this.canvas.getBoundingClientRect();
      const scaleX = (rect.width / this.canvas.width) || 1;
      const scaleY = (rect.height / this.canvas.height) || 1;
      this.mouse.sx = e.clientX - rect.left;
      this.mouse.sy = e.clientY - rect.top;
      this.mouse.x = this.mouse.sx / scaleX;
      this.mouse.y = this.mouse.sy / scaleY;
    };
    this.canvas.addEventListener('mousemove', updateMouse);
    this.canvas.addEventListener('mousedown', (e) => {
      updateMouse(e);
      if (e.button === 0) { this.mouseDown = true; this.mouseJustDown = true; }
      if (e.button === 2) this.rightDown = true;
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouseDown = false;
      if (e.button === 2) this.rightDown = false;
    });
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  down(code) { return this.keys.has(code); }
  pressed(code) { return this.justPressed.has(code); }
  released(code) { return this.justReleased.has(code); }

  // 每逻辑帧末调用，清理“刚刚”状态
  postUpdate() {
    this.justPressed.clear();
    this.justReleased.clear();
    this.mouseJustDown = false;
  }
}
