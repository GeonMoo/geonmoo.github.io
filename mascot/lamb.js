/* global L2Dwidget */

(() => {
  const button = document.querySelector('button');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  function showStill() {
    document.body.dataset.model = 'still';
  }

  function loadModel() {
    if (reducedMotion.matches) return;
    if (typeof L2Dwidget === 'undefined') {
      showStill();
      return;
    }

    L2Dwidget.on('create-canvas', canvas => {
      queueMicrotask(() => {
        const context = canvas.getContext('webgl2') || canvas.getContext('webgl');
        document.body.dataset.model = context ? 'ready' : 'still';
      });
      canvas.addEventListener('webglcontextlost', showStill);
    });
    // The widget holds one model per window, so the sidebar runs it in this frame.
    L2Dwidget.init({
      model: { jsonPath: 'sheep/v3/lamb.model.json' },
      display: { position: 'left', width: innerWidth, height: innerHeight, vOffset: 0 },
      mobile: { show: true, scale: 1 }
    });
    // The iframe only receives pointer movement inside the avatar itself.
    const frame = window.frameElement;
    if (frame) {
      const follow = event => {
        if (reducedMotion.matches || parent.getComputedStyle(frame).visibility !== 'visible') return;
        const rect = frame.getBoundingClientRect();
        const x = event.clientX - rect.left - rect.width / 2;
        const y = event.clientY - rect.top - rect.height / 2;
        const scale = Math.min(1, innerWidth / (2 * Math.hypot(x, y)));
        window.dispatchEvent(new MouseEvent('mousemove', {
          clientX: x * scale + innerWidth / 2,
          clientY: y * scale + innerHeight / 2
        }));
      };
      parent.addEventListener('mousemove', follow);
      window.addEventListener('pagehide', () => parent.removeEventListener('mousemove', follow));
    }
    reducedMotion.removeEventListener('change', loadModel);
  }

  button.addEventListener('click', event => {
    if (reducedMotion.matches || document.body.dataset.model !== 'ready') {
      button.toggleAttribute('data-tilted');
    } else if (event.detail === 0) {
      const { left, top, width, height } = button.getBoundingClientRect();
      button.dispatchEvent(new MouseEvent('mousedown', {
        bubbles: true,
        clientX: left + width / 2,
        clientY: top + height / 2
      }));
    }
  });

  reducedMotion.addEventListener('change', loadModel);
  loadModel();
})();
