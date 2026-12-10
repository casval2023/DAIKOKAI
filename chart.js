function makeChart(canvas, selectPort) {
  const ctx = canvas.getContext('2d');
  const box = { w: 1200, h: 584 };
  const playerColors = ['#245c9e', '#a94336'];
  const coastline = new Path2D(BoardLand.join(' '));
  const seaWords = [
    { x: 480, y: 309, name: '大 西 洋' },
    { x: 848, y: 411, name: 'イ ン ド 洋' },
    { x: 155, y: 402, name: '太 平 洋' },
  ];
  const worldMarkers = [
    [251, 154, '北アメリカ'], [417, 383, '南アメリカ'], [667, 299, 'アフリカ'],
    [674, 133, 'ヨーロッパ'], [926, 151, 'アジア'],
  ];
  let game = null;
  let highlightedRoutes = new Set();
  let magnification = 1;
  let center = [box.w / 2, box.h / 2];
  let transform = null;
  let pointer = null;
  let mode = 'world';

  const measures = World.routes.map((route) => {
    const segments = route.paths.flatMap((path) => path.slice(1).map((end, i) => {
      const start = path[i];
      return { start, end, length: Math.hypot(end[0] - start[0], end[1] - start[1]) };
    }));
    return { segments, length: segments.reduce((sum, { length }) => sum + length, 0) };
  });

  function pointOnRoute(id, portion) {
    const { segments, length } = measures[id];
    let remaining = Math.max(0, Math.min(1, portion)) * length;
    for (const line of segments) {
      if (remaining <= line.length) {
        const fraction = remaining / line.length;
        return line.start.map((coord, index) => coord + (line.end[index] - coord) * fraction);
      }
      remaining -= line.length;
    }
    return segments.at(-1).end;
  }

  function playerPosition(player) {
    if (!player.travel) return World.ports[player.port].position;
    const leg = player.travel;
    const route = World.routes[leg.route];
    const progress = leg.moved / route.steps;
    return pointOnRoute(leg.route, leg.from === route.a ? progress : 1 - progress);
  }

  function chartScale(w, h) {
    return Math.min(w / box.w, h / box.h) * magnification;
  }

  function view(which) {
    mode = which;
    if (which === 'ship') {
      magnification = canvas.clientWidth < 550 ? 4.0 : 2.7;
      if (game) center = playerPosition(game.players[game.active]);
    } else {
      magnification = 1;
      center = [box.w / 2, box.h / 2];
    }
    paint();
  }

  function setState(state, routes, followPlayer = false) {
    game = state;
    highlightedRoutes = new Set(routes);
    if (followPlayer && mode === 'ship') center = playerPosition(game.players[game.active]);
    paint();
  }

  function zoom(factor) {
    magnification = Math.min(7, Math.max(1, magnification * factor));
    if (magnification === 1) {
      view('world');
      return;
    }
    mode = 'manual';
    paint();
  }

  function drawTrack(route, id, reachable, unit) {
    const emphasis = highlightedRoutes.has(id);
    const underway = game?.players.some(({ travel }) => travel?.route === id);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = (emphasis || underway ? 2.7 : 1.35) * unit;
    ctx.strokeStyle = emphasis ? '#007364' : underway ? '#2b748b' : route.kind === 'land' ? '#78529a' : '#756747';
    if (route.kind === 'land') ctx.setLineDash([3 * unit, 2 * unit]);
    for (const path of route.paths) {
      ctx.beginPath();
      ctx.moveTo(...path[0]);
      for (const point of path.slice(1)) ctx.lineTo(...point);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    if (route.kind === 'land') return;
    if (unit > 3 && !reachable && !emphasis && !underway) return;
    const dot = (emphasis || reachable ? 1.9 : 1.2) * unit;
    ctx.fillStyle = emphasis ? '#14785f' : '#fff8e3';
    ctx.strokeStyle = emphasis ? '#165d4f' : '#897955';
    ctx.lineWidth = .65 * unit;
    for (let step = 1; step < route.steps; step += 1) {
      const [x, y] = pointOnRoute(id, step / route.steps);
      ctx.beginPath();
      ctx.rect(x - dot, y - dot, dot * 2, dot * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  function drawGeography(w, h, scale, offset) {
    const water = ctx.createLinearGradient(0, 0, w, h);
    water.addColorStop(0, '#d2e6dc');
    water.addColorStop(0.48, '#b7d9d5');
    water.addColorStop(1, '#95c2c4');
    ctx.fillStyle = water;
    ctx.fillRect(0, 0, w, h);
    ctx.setTransform(scale * offset.dpr, 0, 0, scale * offset.dpr, offset.x * offset.dpr, offset.y * offset.dpr);
    ctx.strokeStyle = '#5c929444';
    ctx.lineWidth = .8;
    for (let x = 0; x <= box.w; x += 50) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, box.h);
      ctx.stroke();
    }
    for (let y = 0; y <= box.h; y += 50) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(box.w, y);
      ctx.stroke();
    }
    const landColor = ctx.createLinearGradient(110, 0, 900, 650);
    landColor.addColorStop(0, '#f9ecc9');
    landColor.addColorStop(0.62, '#efe0b7');
    landColor.addColorStop(1, '#e6d5a9');
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#76a5a564';
    ctx.stroke(coastline);
    ctx.fillStyle = landColor;
    ctx.fill(coastline);
    ctx.lineWidth = 0.8;
    ctx.strokeStyle = '#7a9078';
    ctx.stroke(coastline);
    drawCompass(1100, 520);
    ctx.font = 'italic 23px serif';
    ctx.fillStyle = '#497b77aa';
    ctx.textAlign = 'center';
    for (const word of seaWords) ctx.fillText(word.name, word.x, word.y);
    ctx.font = '17px serif';
    ctx.fillStyle = '#7d7251b8';
    for (const [x, y, label] of worldMarkers) ctx.fillText(label, x, y);
  }

  function drawCompass(x, y) {
    ctx.save();
    ctx.translate(x, y);
    ctx.strokeStyle = '#486c6e9e';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.arc(0, 0, 27, 0, 2 * Math.PI);
    ctx.stroke();
    for (let i = 0; i < 4; i += 1) {
      ctx.rotate(Math.PI / 2);
      ctx.beginPath();
      ctx.moveTo(0, -39);
      ctx.lineTo(6, -5);
      ctx.lineTo(0, 0);
      ctx.lineTo(-6, -5);
      ctx.closePath();
      ctx.fillStyle = i === 0 ? '#456c70' : '#e8e9c6';
      ctx.fill();
      ctx.stroke();
    }
    ctx.textAlign = 'center';
    ctx.fillStyle = '#365e64';
    ctx.font = 'bold 15px serif';
    ctx.fillText('N', 0, -45);
    ctx.restore();
  }

  function drawPorts(w, h, origin, nextPorts, unit) {
    for (const port of World.ports) {
      const highlighted = nextPorts.has(port.id);
      const dot = (highlighted || port.id === origin ? 5.3 : 3.5) * unit;
      ctx.beginPath();
      ctx.arc(...port.position, dot, 0, Math.PI * 2);
      ctx.fillStyle = highlighted ? '#087364' : '#8d5936';
      ctx.fill();
      ctx.strokeStyle = '#fff8df';
      ctx.lineWidth = 1.5 * unit;
      ctx.stroke();
    }

    const dpr = transform.dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const order = [...World.ports].sort((a, b) => {
      const weight = (port) => port.id === origin ? 2 : nextPorts.has(port.id) ? 1 : 0;
      return weight(b) - weight(a);
    });
    const taken = [];
    for (const port of order) {
      const special = port.id === origin || nextPorts.has(port.id);
      if (w < 520 && magnification === 1 && !special && (port.id % 3 !== 0)) continue;
      const [x, y] = project(port.position);
      if (x < -4 || y < -4 || x > w + 4 || y > h + 4) continue;
      const font = special ? 13 : w < 610 ? 10 : 11;
      ctx.font = `${special ? 'bold' : '600'} ${font}px sans-serif`;
      const text = port.name;
      const width = ctx.measureText(text).width;
      const candidates = [[x + 8, y - 5], [x - width - 8, y - 5], [x - width / 2, y + 16], [x - width / 2, y - 10]];
      const spot = candidates.find(([left, bottom]) => left >= 2 && left + width <= w - 2
        && bottom >= font && bottom < h - 2
        && taken.every(([l, t, r, b]) => left + width + 3 < l || left - 3 > r || bottom + 2 < t || bottom - font - 1 > b));
      if (!spot) continue;
      taken.push([spot[0], spot[1] - font, spot[0] + width, spot[1]]);
      ctx.textAlign = 'left';
      ctx.strokeStyle = '#fff8e2e3';
      ctx.lineWidth = 3;
      ctx.strokeText(text, ...spot);
      ctx.fillStyle = special ? '#0c5046' : '#4e4128';
      ctx.fillText(text, ...spot);
    }
  }

  function drawBoats() {
    if (!game) return;
    const positions = game.players.map((player) => project(playerPosition(player)));
    const overlap = Math.hypot(positions[0][0] - positions[1][0], positions[0][1] - positions[1][1]) < 30;
    for (const [i, [x, y]] of positions.entries()) {
      const tx = overlap ? x + (i ? 13 : -13) : x;
      const ty = y - 15;
      const active = i === game.active && !game.finished;
      const r = active ? 12 : 10;
      ctx.fillStyle = playerColors[i];
      ctx.strokeStyle = '#fffdf3';
      ctx.lineWidth = active ? 2.6 : 1.8;
      ctx.beginPath();
      ctx.arc(tx, ty, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = 'white';
      ctx.textAlign = 'center';
      ctx.font = '800 12px sans-serif';
      ctx.fillText(String(i + 1), tx, ty + 4);
    }
  }

  function project([x, y]) {
    return [x * transform.scale + transform.x, y * transform.scale + transform.y];
  }

  function paint() {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const scale = chartScale(w, h);
    transform = { dpr, scale, x: w / 2 - center[0] * scale, y: h / 2 - center[1] * scale };
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawGeography(w, h, scale, transform);
    const active = game?.players[game.active];
    const origin = active?.travel ? -1 : (active?.port ?? -1);
    const allowed = new Set(origin < 0 || game?.finished ? [] : Rules.connections(origin).map(({ to }) => to));
    const unit = 1 / scale;
    World.routes.forEach((route, id) => drawTrack(route, id, allowed.has(route.a) || allowed.has(route.b), unit));
    drawPorts(w, h, origin, allowed, unit);
    drawBoats();
  }

  canvas.addEventListener('pointerdown', (event) => {
    pointer = { x: event.clientX, y: event.clientY, start: center, moved: false };
    canvas.setPointerCapture(event.pointerId);
  });

  canvas.addEventListener('pointermove', (event) => {
    if (!pointer || !transform) return;
    const dx = event.clientX - pointer.x;
    const dy = event.clientY - pointer.y;
    if (Math.hypot(dx, dy) < 6 && !pointer.moved) return;
    pointer.moved = true;
    mode = 'manual';
    center = [
      Math.max(0, Math.min(box.w, pointer.start[0] - dx / transform.scale)),
      Math.max(0, Math.min(box.h, pointer.start[1] - dy / transform.scale)),
    ];
    paint();
  });

  canvas.addEventListener('pointerup', (event) => {
    if (!pointer?.moved && transform) {
      const rect = canvas.getBoundingClientRect();
      const at = [event.clientX - rect.left, event.clientY - rect.top];
      const chosen = World.ports.map((port) => {
        const screen = project(port.position);
        return [port, Math.hypot(screen[0] - at[0], screen[1] - at[1])];
      }).sort((a, b) => a[1] - b[1])[0];
      if (chosen?.[1] < 17) selectPort(chosen[0].id);
    }
    pointer = null;
  });

  canvas.addEventListener('pointercancel', () => { pointer = null; });
  new ResizeObserver(paint).observe(canvas);
  return { view, zoom, setState };
}
