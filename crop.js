import { cropRect } from './core.js';

const MIN_ZOOM = 100;
const MAX_ZOOM = 300;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export function cropArea(width, height, ratio, settings) {
  const base = cropRect(width, height, ratio);
  const zoom = clamp(settings?.cropZoom ?? MIN_ZOOM, MIN_ZOOM, MAX_ZOOM) / 100;
  const cropWidth = base.width / zoom;
  const cropHeight = base.height / zoom;
  return {
    x: (width - cropWidth) * clamp(settings?.cropX ?? 50, 0, 100) / 100,
    y: (height - cropHeight) * clamp(settings?.cropY ?? 50, 0, 100) / 100,
    width: cropWidth,
    height: cropHeight,
  };
}

export function moveCrop(area, dx, dy, width, height) {
  return {
    ...area,
    x: clamp(area.x + dx, 0, width - area.width),
    y: clamp(area.y + dy, 0, height - area.height),
  };
}

export function resizeCrop(area, dx, dy, corner, width, height, baseWidth) {
  const fromLeft = corner.endsWith('w');
  const fromTop = corner.startsWith('n');
  const anchorX = fromLeft ? area.x + area.width : area.x;
  const anchorY = fromTop ? area.y + area.height : area.y;
  const ratio = area.width / area.height;
  const projected = ((fromLeft ? -dx : dx) + (fromTop ? -dy : dy) / ratio) / (1 + 1 / ratio ** 2);
  const maxWidth = Math.min(baseWidth, fromLeft ? anchorX : width - anchorX,
    (fromTop ? anchorY : height - anchorY) * ratio);
  const nextWidth = clamp(area.width + projected, baseWidth / (MAX_ZOOM / MIN_ZOOM), maxWidth);
  const nextHeight = nextWidth / ratio;
  return {
    x: fromLeft ? anchorX - nextWidth : anchorX,
    y: fromTop ? anchorY - nextHeight : anchorY,
    width: nextWidth,
    height: nextHeight,
  };
}

export function cropSettings(area, width, height, baseWidth) {
  const percent = (offset, range) => range < 1e-7 ? 50 : clamp(100 * offset / range, 0, 100);
  return {
    cropX: percent(area.x, width - area.width),
    cropY: percent(area.y, height - area.height),
    cropZoom: clamp(MIN_ZOOM * baseWidth / area.width, MIN_ZOOM, MAX_ZOOM),
  };
}

export function createCropEditor({ dialog, ratios }) {
  const find = selector => dialog.querySelector(selector);
  const stage = find('.crop-stage');
  const surface = find('.crop-surface');
  const canvas = find('canvas');
  const selection = find('.crop-selection');
  const ratio = find('select');
  const zoom = find('input');
  let area, bounds, apply, gesture;
  const directions = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  for (const option of ratios) ratio.add(new Option(option.textContent, option.value));

  const base = () => cropRect(canvas.width, canvas.height, bounds(ratio.value));
  const settings = () => cropSettings(area, canvas.width, canvas.height, base().width);
  function draw() {
    selection.style.left = (100 * area.x / canvas.width) + '%';
    selection.style.top = (100 * area.y / canvas.height) + '%';
    selection.style.width = (100 * area.width / canvas.width) + '%';
    selection.style.height = (100 * area.height / canvas.height) + '%';
    zoom.value = Math.round(settings().cropZoom);
    zoom.setAttribute('aria-valuetext', zoom.value + '%');
  }
  const observer = new ResizeObserver(() => {
    const scale = Math.min(stage.clientWidth / canvas.width, stage.clientHeight / canvas.height);
    surface.style.width = (canvas.width * scale) + 'px';
    surface.style.height = (canvas.height * scale) + 'px';
  });

  ratio.addEventListener('change', () => {
    const previous = area;
    const zoomValue = Number(zoom.value);
    area = cropArea(canvas.width, canvas.height, bounds(ratio.value), { cropZoom: zoomValue });
    area = moveCrop(area, (previous.width - area.width) / 2 + previous.x - area.x,
      (previous.height - area.height) / 2 + previous.y - area.y, canvas.width, canvas.height);
    draw();
  });
  zoom.addEventListener('input', () => {
    const previous = area;
    area = cropArea(canvas.width, canvas.height, bounds(ratio.value), { cropZoom: Number(zoom.value) });
    area = moveCrop(area, (previous.width - area.width) / 2 + previous.x - area.x,
      (previous.height - area.height) / 2 + previous.y - area.y, canvas.width, canvas.height);
    draw();
  });
  selection.addEventListener('keydown', event => {
    const direction = directions[event.key];
    if (!direction) return;
    event.preventDefault();
    const [dx, dy] = direction;
    const step = event.shiftKey ? 0.05 : 0.01;
    area = moveCrop(area, dx * canvas.width * step, dy * canvas.height * step, canvas.width, canvas.height);
    draw();
  });
  surface.addEventListener('pointerdown', event => {
    if (event.button !== 0 || gesture) return;
    const box = surface.getBoundingClientRect();
    if (event.target === canvas) {
      area = moveCrop(area, (event.clientX - box.x) * canvas.width / box.width - area.x - area.width / 2,
        (event.clientY - box.y) * canvas.height / box.height - area.y - area.height / 2, canvas.width, canvas.height);
      draw();
    }
    gesture = { id: event.pointerId, x: event.clientX, y: event.clientY, area,
      scaleX: canvas.width / box.width, scaleY: canvas.height / box.height, corner: event.target.dataset.corner };
    surface.setPointerCapture(event.pointerId);
  });
  surface.addEventListener('pointermove', event => {
    if (event.pointerId !== gesture?.id) return;
    const dx = (event.clientX - gesture.x) * gesture.scaleX;
    const dy = (event.clientY - gesture.y) * gesture.scaleY;
    area = gesture.corner
      ? resizeCrop(gesture.area, dx, dy, gesture.corner, canvas.width, canvas.height, base().width)
      : moveCrop(gesture.area, dx, dy, canvas.width, canvas.height);
    draw();
  });
  surface.addEventListener('lostpointercapture', () => { gesture = null; });
  find('#reset-crop').addEventListener('click', () => {
    area = cropArea(canvas.width, canvas.height, bounds(ratio.value));
    draw();
  });
  find('#crop-cancel').addEventListener('click', () => dialog.close());
  find('#crop-apply').addEventListener('click', () => {
    apply({ ...settings(), ratio: ratio.value });
    dialog.close();
  });
  dialog.addEventListener('close', () => {
    observer.disconnect();
    gesture = null;
    canvas.width = canvas.height = 1;
  });

  return (source, current, aspectRatio, onApply) => {
    bounds = aspectRatio;
    apply = onApply;
    ratio.value = current.ratio;
    canvas.width = source.width;
    canvas.height = source.height;
    canvas.getContext('2d').drawImage(source, 0, 0);
    area = cropArea(canvas.width, canvas.height, bounds(ratio.value), current);
    draw();
    dialog.showModal();
    observer.observe(stage);
    selection.focus();
  };
}
