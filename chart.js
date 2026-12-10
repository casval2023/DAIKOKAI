function makeChart(canvas, selectPort) {
  const ctx = canvas.getContext('2d');
  const box = { w: 1200, h: 690 };
  const playerColors = ['#245c9e', '#a94336'];
  const coastlines = [
    'M 0 0 H 312 L 290 29 262 33 250 53 231 68 258 90 275 105 258 120 226 123 214 141 201 144 192 173 177 182 177 196 191 217 177 224 151 218 139 229 123 234 124 256 146 253 158 258 175 251 183 274 211 295 234 304 246 324 272 321 264 337 250 341 230 333 223 320 192 304 169 286 159 285 149 270 128 267 115 255 91 227 78 216 70 190 56 185 46 152 39 143 22 154 13 141 25 125 22 110 0 108 Z',
    'M 229 313 L 258 318 277 335 299 331 323 337 342 351 363 360 388 367 409 383 414 400 405 429 397 451 381 475 387 494 367 514 349 519 341 542 341 557 324 578 319 611 308 642 297 659 273 650 265 630 258 616 248 599 249 573 239 554 243 530 232 500 235 474 223 451 216 433 210 405 220 381 211 361 221 342 Z',
    'M 289 0 H 432 L 422 18 416 41 397 59 387 89 371 105 358 101 343 82 342 65 322 48 318 27 Z',
    'M 470 54 L 481 39 493 43 505 42 519 48 507 57 490 59 Z',
    'M 548 105 L 536 89 540 78 532 70 539 60 550 70 553 85 565 97 558 106 Z',
    'M 523 92 L 515 94 515 82 523 76 530 80 529 90 Z',
    'M 577 83 L 582 64 578 47 588 26 603 10 622 20 632 26 641 20 640 0 H 1200 V 115 L 1170 113 1156 123 1135 110 1130 120 1112 119 1096 138 1089 147 1076 139 1072 166 1059 189 1045 203 1031 227 1015 232 1003 249 997 273 1004 291 1011 312 1001 330 986 324 973 302 979 277 965 261 939 251 920 228 897 233 886 250 881 265 887 282 882 293 870 298 854 273 842 255 835 237 817 222 789 216 769 206 751 205 741 220 728 225 713 208 713 185 697 174 671 163 652 159 646 149 631 134 617 129 611 140 618 151 612 157 601 151 595 134 579 126 574 141 556 144 548 156 531 150 536 128 548 112 559 111 566 98 Z',
    'M 548 175 L 562 162 586 169 616 163 645 178 671 176 699 185 709 204 725 220 741 257 735 267 754 286 784 293 771 321 754 339 744 365 738 389 729 401 726 427 715 446 719 470 707 500 689 530 667 543 646 547 625 525 614 501 607 472 601 444 594 419 607 394 597 373 579 357 555 350 537 338 519 319 508 293 511 263 518 242 522 217 541 202 Z',
    'M 749 432 L 755 413 766 426 762 448 751 471 741 485 732 476 735 457 Z',
    'M 897 314 L 890 305 897 298 909 310 909 320 902 330 Z',
    'M 986 347 L 978 343 984 329 993 333 999 348 1018 363 1023 374 1016 379 1002 365 Z',
    'M 1045 317 L 1066 307 1078 316 1072 334 1058 347 1037 350 1033 334 Z',
    'M 1018 380 L 1042 381 1071 384 1071 392 1043 391 1022 388 Z',
    'M 1110 368 L 1119 359 1134 368 1132 376 1120 372 1122 391 1116 394 1109 381 Z',
    'M 1076 269 L 1072 247 1080 243 1091 256 1088 265 1094 277 1085 284 Z',
    'M 1089 168 L 1102 161 1108 150 1118 148 1127 137 1132 117 1141 115 1143 132 1132 155 1119 160 1111 173 1099 177 1091 176 Z',
    'M 1142 118 L 1138 111 1152 99 1161 103 1158 113 Z',
    'M 1116 467 L 1102 458 1104 441 1112 416 1130 408 1144 416 1158 407 1168 419 1177 416 1188 397 1198 402 1200 480 1183 487 1173 479 1155 482 1143 472 Z',
  ].map((outline) => new Path2D(outline));

  const seaWords = [
    { x: 392, y: 264, name: '大 西 洋' },
    { x: 842, y: 430, name: 'イ ン ド 洋' },
    { x: 114, y: 373, name: '太 平 洋' },
  ];
  const worldMarkers = [
    [174, 129, '北アメリカ'], [311, 449, '南アメリカ'], [660, 292, 'アフリカ'],
    [720, 93, 'ヨーロッパ'], [966, 145, 'アジア'],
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
      magnification = canvas.clientWidth < 550 ? 2.9 : 2;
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
    ctx.strokeStyle = emphasis ? '#007364' : underway ? '#2b748b' : '#756747';
    for (const path of route.paths) {
      ctx.beginPath();
      ctx.moveTo(...path[0]);
      for (const point of path.slice(1)) ctx.lineTo(...point);
      ctx.stroke();
    }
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
    for (const land of coastlines) {
      ctx.lineWidth = 6;
      ctx.strokeStyle = '#76a5a564';
      ctx.stroke(land);
      ctx.fillStyle = landColor;
      ctx.fill(land);
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = '#7a9078';
      ctx.stroke(land);
    }
    drawCompass(1077, 555);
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
