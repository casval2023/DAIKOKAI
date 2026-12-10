(() => {
  const saveKey = 'daikokai-sugoroku:v02';
  const byId = (id) => document.getElementById(id);
  const command = byId('command');
  const digits = new Intl.NumberFormat('ja-JP', { maximumFractionDigits: 0 });
  const money = (amount) => `${digits.format(amount)}G`;
  const esc = (value) => String(value).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[c]);
  const title = (id) => esc(game.players[id].name);
  const action = (label, key, kind = 'outline', attrs = '') =>
    `<button class="button button-${kind}" type="button" data-action="${key}" ${attrs}>${label}</button>`;
  const note = (label) => {
    const node = byId('notice');
    node.textContent = label;
    node.hidden = !label;
  };

  const savedGame = restore();
  let needsSetup = !savedGame;
  let game = savedGame || Rules.newGame(['船長1', '船長2']);
  let viewer = null;
  let tab = 'sail';
  let selectedPort = null;
  const chart = makeChart(byId('chart'), (port) => {
    if (viewer === null || game.finished || game.events.length || game.players[viewer].dock) return;
    if (port !== game.players[viewer].port) {
      if (byId('map-modal').open) byId('map-modal').close();
      selectPort(port);
    }
  });

  function restore() {
    try {
      const raw = localStorage.getItem(saveKey);
      if (!raw) return null;
      const saved = JSON.parse(raw);
      if (![2, 3, 4, 5, Rules.version].includes(saved.version) || !Rules.lengths.includes(saved.rounds) ||
          !Number.isInteger(saved.turn) || saved.turn < 0 || saved.turn > saved.rounds ||
          saved.players?.length !== 2 || saved.pending?.length !== 2 || !Array.isArray(saved.events) ||
          !saved.market || !saved.players.every((p) => World.ports[p.port] && typeof p.name === 'string' &&
            Number.isFinite(p.cash) && p.fleet?.length && p.fleet.every((id) => World.ships[id]) &&
            p.cargo && p.basis && p.shares && Array.isArray(p.rumors) && Array.isArray(p.log) &&
            (!p.travel || (World.routes[p.travel.route] && World.ports[p.travel.to])))) throw Error('save');
      if (saved.version < Rules.version) {
        if (saved.version === 2 && saved.turn === 0) saved.players.forEach((player) => { player.dock = false; });
        if (saved.version < 4) {
          saved.priceSeed = (saved.seed ^ 0xa17c9e25) >>> 0;
          saved.drift = World.ports.map(() => 0);
        }
        for (const player of saved.players) {
          if (saved.version < 5) Rules.remapTravel(player.travel);
          const liability = Rules.gold((player.debt ?? 0) + Math.max(0, -player.cash));
          player.cash = Rules.gold(Math.max(0, player.cash));
          player.debt = Math.min(liability, Rules.collateral(player));
          player.unpaid = liability - player.debt;
          for (const origin in player.basis) player.basis[origin] = Rules.gold(player.basis[origin]);
          for (const rumor of player.rumors) rumor.price = Rules.gold(rumor.price);
          player.log = player.log.map((row) => row.replace(/-?\d+\.\d+(?=G)/g, (value) => String(Rules.gold(Number(value)))));
        }
        for (const event of saved.events) {
          for (const item of [event.offer?.item, event.offer?.reply]) {
            if (item?.kind === 'cash') {
              item.value = Rules.gold(item.value);
              if (!item.value) item.kind = 'none';
            }
          }
        }
        saved.version = Rules.version;
        if (saved.pending.some(Boolean)) {
          note('旧版で結果待ちだった行動を取り消しました。このターンの行動を選び直してください。');
          saved.pending = [null, null];
        }
      }
      if (saved.drift?.length !== World.ports.length ||
          !saved.drift.every((offset) => Number.isInteger(offset) && Math.abs(offset) <= 8) ||
          !Number.isInteger(saved.priceSeed) ||
          !saved.players.every((player) => [player.cash, player.debt, player.unpaid].every((amount) =>
            Number.isSafeInteger(amount) && amount >= 0) && player.debt <= Rules.collateral(player))) throw Error('financial save');
      return saved;
    } catch {
      note('保存した対戦を読み込めなかったため、新しい対戦を表示しました。');
      return null;
    }
  }

  function save() {
    try {
      localStorage.setItem(saveKey, JSON.stringify(game));
    } catch {
      note('この端末では途中保存ができませんでした。画面を閉じると対戦が失われます。');
    }
  }

  function inputOwner() {
    const next = game.events[0];
    if (next?.type === 'merchant') return next.id;
    if (next?.type === 'meet') {
      if (next.offer?.reply) return next.offer.id;
      if (next.offer) return 1 - next.offer.id;
    }
    return [0, 1].find((id) => !game.players[id].travel && !game.pending[id]) ?? 0;
  }

  function payAttention() {
    viewer = inputOwner();
    tab = game.players[viewer].dock ? 'port' : game.turn === 0 ? 'ship' : 'sail';
    render(true);
  }

  function commit(ok, failure = 'この行動を選べません。入力を確認してください。') {
    if (!ok) {
      note(failure);
      return;
    }
    note('');
    const eventType = game.events[0]?.type;
    if (game.finished || eventType === 'period' || eventType === 'cross' || viewer !== inputOwner()) {
      viewer = null;
    }
    if (viewer !== null) tab = game.players[viewer].dock ? 'port' : game.turn === 0 ? 'ship' : 'sail';
    selectedPort = null;
    save();
    render(true);
  }

  function selectPort(id) {
    selectedPort = id;
    tab = 'sail';
    render();
  }

  function render(follow = false) {
    byId('play').dataset.screen = !game.finished && (game.events.length || viewer === null) ? 'handoff' : game.finished ? 'result' : tab;
    const count = Math.min(game.turn + 1, game.rounds);
    byId('clock').innerHTML = game.finished
      ? `<strong>全${game.rounds}ターン終了</strong>`
      : `<strong>第${count}ターン</strong><span>全${game.rounds} · 第${Math.floor(game.turn / 30) + 1}期</span>
        <span class="clock-remaining">次の精算まで ${30 - game.turn % 30}ターン</span>`;
    byId('scoreboard').innerHTML = game.players.map((player, id) => {
      const location = player.travel ? `${Rules.name(player.travel.goal ?? player.travel.to)}へ航海中` : Rules.name(player.port);
      const status = game.pending[id] ? '入力済み' : player.travel ? '航行中' : player.dock ? '寄港' : '停泊';
      return `<article class="player${viewer === id ? ' current' : ''}" data-player="${id}">
        <span class="player-index">${id + 1}</span><div class="player-name"><strong>${title(id)}</strong><small>${location}</small></div>
        <span class="player-status">${status}</span></article>`;
    }).join('');

    const captain = viewer ?? inputOwner();
    const plan = Rules.destinations(game.players[captain].port).find(({ port }) => port === selectedPort);
    chart.setState({ ...game, active: captain }, plan?.routes || [], follow);
    const event = game.events[0];
    let heading = '';
    let content = '';
    if (game.finished) {
      heading = '航海終了';
      const scores = Rules.standings(game);
      const difference = scores[0].total - scores[1].total;
      const result = Math.abs(difference) < 0.000001 ? '引き分け' : `${title(difference > 0 ? 0 : 1)}の勝ち！`;
      const fields = [['現金', 'cash'], ['借入残高', 'debt'], ['未払い', 'unpaid'], ['船', 'fleet'], ['積荷', 'cargo'], ['シェア', 'shares'], ['覇者ボーナス', 'regions'], ['合計', 'total']];
      content = `<div class="outcome"><h3>${result}</h3></div><table class="ledger-table">
        <thead><tr><th scope="col">内訳</th>${scores.map(({id}) => `<th scope="col">${title(id)}</th>`).join('')}</tr></thead>
        <tbody>${fields.map(([label, key]) => `<tr><th scope="row">${label}</th>${scores.map((score) => `<td>${money(score[key])}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    } else if (event?.type === 'period') {
      heading = `第${game.turn / 30}期の精算`;
      content = `<p>船の給料とシェア収入を精算し、次の期に入ります。</p>${action('次の期へ進む', 'event-skip', 'primary')}`;
    } else if (event?.type === 'cross') {
      heading = '海上ですれ違った';
      content = `<p>ふたりの船が同じ航路で出会いました。最新の噂を教え合えます。</p>
        <div class="action-row">${action('噂を交換する', 'event-share', 'primary')}${action('見送る', 'event-skip')}</div>`;
    } else if (viewer === null) {
      heading = `${title(inputOwner())}の入力`;
      content = `<p>表示された船長に携帯を渡し、その船長が入力画面を開きます。</p>${action('自分の画面を開く', 'open', 'primary')}`;
    } else if (event) {
      ({ heading, content } = eventPanel(event));
    } else {
      const player = game.players[viewer];
      heading = Rules.name(player.port);
      content = `<div class="captain-summary"><strong>${title(viewer)}</strong><span>所持金 ${money(player.cash)}</span><span>借入 ${money(player.debt)}</span>${player.unpaid ? `<span>未払い ${money(player.unpaid)}</span>` : ''}
        <span>積荷 ${Rules.load(player)}/${Rules.hold(player)}</span></div>
        <p class="local-shares" ${tab === 'port' ? '' : 'hidden'}>${esc(Rules.name(player.port))}のシェア ·
          自分 <strong>${Rules.share(player)}口</strong> ／ 相手 <strong>${Rules.share(game.players[1 - viewer], player.port)}口</strong></p>
        <nav class="actions-tabs" aria-label="行動メニュー">
          ${action('航海', 'tab-sail', 'outline', `aria-pressed="${tab === 'sail'}" ${player.dock ? 'disabled' : ''}`)}
          ${action(player.dock ? '寄港・交易' : '港・交易', 'tab-port', 'outline', `aria-pressed="${tab === 'port'}"`)}
          ${action('噂メモ', 'tab-rumors', 'outline', `aria-pressed="${tab === 'rumors'}"`)}
          ${action('造船・探索', 'tab-ship', 'outline', `aria-pressed="${tab === 'ship'}" ${player.dock ? 'disabled' : ''}`)}
        </nav>
        ${tab === 'port' ? harborPanel(player) : tab === 'rumors' ? rumorPanel(player) : tab === 'ship' ? shipPanel(player) : sailPanel(player)}`;
    }
    byId('turn-header').dataset.player = viewer ?? inputOwner();
    byId('turn-header').innerHTML = `<h2 class="port-title">${heading}</h2>`;
    command.innerHTML = `<div class="panel">${content}</div>`;
    if (byId('port-form')) priceSummary();
  }

  function sailPanel(player) {
    const plans = Rules.destinations(player.port);
    const sailingTurns = ({ distance }) => Math.ceil(distance / Rules.speed(player));
    const journey = ({ routes }) => routes.some((id) => World.routes[id].kind === 'land') ? '移動' : '航海';

    const cards = plans.slice(0, 3).map((plan) => `<button type="button" class="button button-outline route"
      data-action="route" data-port="${plan.port}" aria-pressed="${selectedPort === plan.port}">
      <span>${Rules.name(plan.port)}</span><span>${plan.distance}マス</span><small>${journey(plan)} ${sailingTurns(plan)}ターン</small></button>`).join('');
    const select = plans.map((plan) => `<option value="${plan.port}" ${selectedPort === plan.port ? 'selected' : ''}>
      ${Rules.name(plan.port)}（${journey(plan)}${sailingTurns(plan)}ターン）</option>`).join('');
    const plan = plans.find(({ port }) => port === selectedPort);
    return `<h3>目的地を選ぶ</h3><div class="route-list">${cards}</div>
      <label class="destination-select">すべての港
        <select id="destination"><option value="">行き先を選ぶ</option>${select}</select>
      </label>
      ${plan ? `<p class="aside-note">${Rules.name(plan.port)}まで${journey(plan)}${sailingTurns(plan)}ターン ＋ 寄港1ターン</p>` : ''}
      <div class="compact-actions">${action('航路を確定', 'depart', 'primary', plan ? '' : 'disabled')}${action('港で待つ（1ターン）', 'wait')}</div>`;
  }

  function harborPanel(player) {
    const port = World.ports[player.port];
    const cost = Rules.nextShareCost(game, viewer);
    const rows = Object.entries(player.cargo).map(([origin, number]) => `<label class="trade-row">
      <span><strong>${World.ports[origin].good}</strong><small>${Rules.name(origin)}産 · ${number}個 · 売値 ${money(Rules.salePrice(game, Number(origin), port.id))}／個</small></span>
      <input name="sell" class="amount" type="number" inputmode="numeric" min="0" max="${number}" value="0" data-origin="${origin}"
        aria-label="${Rules.name(origin)}の${World.ports[origin].good}を売る数" required></label>`).join('');
    return `<form id="port-form" class="panel">
      <label class="option-row"><input type="checkbox" name="share" ${cost === undefined ? 'disabled' : ''}>
        <span>シェアを1口買う <small>${cost === undefined ? '5口の枠は売り切れ' : `${money(cost)} · 次の1口`}</small></span></label>
      <div class="compact-actions">
        ${action('売買を入力', 'open-trade', 'outline', 'id="open-trade"')}
        ${action(player.heard ? '酒場の噂を聞いた' : '酒場で噂を聞く', 'tavern', 'outline', player.heard ? 'disabled' : '')}
      </div>
      <p class="aside-note" id="trade-access" hidden>売買にはシェア1口が必要です。</p>
      <dialog id="trade-modal" aria-labelledby="trade-heading"><div class="dialog-body">
      <h2 id="trade-heading">積荷の売買</h2>
      <fieldset class="port-goods panel" name="goods" ${Rules.share(player) ? '' : 'disabled'}>
      <div><h3>積荷を売る</h3>${rows || '<p class="aside-note">積荷は空です。</p>'}</div>
      ${rows ? action('積荷をすべて売る', 'sell-all') : ''}
      <label class="trade-row">
        <span><strong>${port.good}を仕入れる</strong><small>${money(Rules.buyPrice(game, port.id))}／個</small></span>
        <input name="buy" class="amount" type="number" inputmode="numeric" min="0" max="0" value="0" required aria-label="仕入れる数">
      </label>
      ${action('積めるだけ仕入れる', 'fill')}
      </fieldset>
      <p id="trade-quote" class="aside-note" role="status"></p>
      ${action('寄港画面に戻る', 'close-trade', 'primary')}
      </div></dialog>
      <p class="aside-note">担保 ${money(Rules.collateral(player))} ／ 借入可能 ${money(Rules.credit(player))}</p>
      <p id="quote" class="trade-total" role="status"></p>
      <button type="submit" class="button button-primary" id="confirm-port">寄港を終える（1ターン）</button>
    </form>`;
  }

  function readOrder(form) {
    const canTrade = !form.elements.namedItem('goods').disabled;
    const sell = canTrade
      ? Object.fromEntries([...form.querySelectorAll('[data-origin]')].map((input) => [input.dataset.origin, Number(input.value)]))
      : {};
    return { type: 'port', sell, buy: canTrade ? Number(form.elements.buy.value) : 0,
      share: form.elements.share.checked };
  }

  function priceSummary() {
    const form = byId('port-form');
    const goods = form.elements.namedItem('goods');
    let quote = Rules.portQuote(game, viewer, readOrder(form));
    if (goods.disabled !== !quote?.access) {
      goods.disabled = !quote?.access;
      quote = Rules.portQuote(game, viewer, readOrder(form));
    }
    byId('trade-access').hidden = Boolean(quote?.access);
    byId('open-trade').disabled = !quote?.access;
    form.elements.buy.max = quote?.max ?? 0;
    const message = form.elements.share.checked && quote && !quote.access
      ? 'シェア代に使える資金が不足しています。'
      : `積荷枠と借入可能額を確認してください。仕入れは最大${quote?.max ?? 0}個です。`;
    const funding = quote?.ok ? [
      quote.borrowed ? `自動借入 ${money(quote.borrowed)}` : '',
      quote.repayment ? `自動返済 ${money(quote.repayment)}` : '',
      quote.paid ? `未払い精算 ${money(quote.paid)}` : '',
    ].filter(Boolean).join(' ／ ') : '';
    byId('quote').textContent = quote?.ok
      ? [`確定後の所持金 ${money(quote.cash)} ／ 借入残高 ${money(quote.debt)}`, funding].filter(Boolean).join(' · ')
      : message;
    byId('trade-quote').textContent = quote?.ok ? `売却 ${money(quote.revenue)} · ${byId('quote').textContent}` : message;
    byId('confirm-port').disabled = !quote?.ok;
  }

  function showRumor(rumor) {
    byId('rumor-heading').textContent = `${rumor.source}で聞いた噂`;
    byId('rumor-message').textContent = `${Rules.name(rumor.port)}の${rumor.note}。第${rumor.turn}ターンの話では、${Rules.name(rumor.good)}産の${World.ports[rumor.good].good}が1個 ${money(rumor.price)} で売れるそうです。`;
    byId('rumor-modal').showModal();
  }

  function rumorPanel(player) {
    const renderRumor = (r) => `<li><strong>${Rules.name(r.port)}の${r.note}</strong>
      <span>${Rules.name(r.good)}産 ${World.ports[r.good].good}の売値 ${money(r.price)}／個</span>
      <small>${r.source} · 第${r.turn}ターン${r.cycle < Math.floor(game.turn / 30) ? ' · 前の期の情報' : ''}</small></li>`;
    const recent = player.rumors.slice(0, 2).map(renderRumor).join('');
    return `<h3>自分の噂メモ</h3>${recent ? `<ul class="rumors">${recent}</ul>` : '<p>酒場や商船から噂を聞けます。</p>'}
      ${recent || player.log.length ? action('噂一覧・航海日誌', 'open-details') : ''}
      <dialog id="rumor-list" aria-labelledby="rumor-list-heading"><div class="dialog-body">
        <h2 id="rumor-list-heading">噂一覧・航海日誌</h2><ul class="rumors">${player.rumors.map(renderRumor).join('')}</ul>
        <ol class="log">${player.log.map((row) => `<li>${esc(row)}</li>`).join('')}</ol>
        ${action('閉じる', 'close-details', 'primary')}
      </div></dialog>`;
  }

  function shipPanel(player) {
    const discovery = World.discoveries[player.port];
    return `<div class="ship-list">${World.ships.map((ship, id) => {
      const owned = player.fleet.filter((which) => which === id).length;
      return `<button type="button" class="button button-outline ship-summary" data-action="ship-info" data-ship="${id}">
        <strong>${ship.name} · ${owned}隻</strong><span>${owned ? `売 ${money(ship.resale)}` : `買 ${money(ship.cost)}`}</span>
      </button>`;
    }).join('')}</div>
      ${discovery && !Object.hasOwn(game.discoveries, player.port) ? action('発見物を探す（1ターン）', 'discover', 'primary') : ''}
      <dialog id="ship-modal" aria-labelledby="ship-heading"><div class="dialog-body" id="ship-detail"></div></dialog>`;
  }

  function showShip(id) {
    const player = game.players[viewer];
    const ship = World.ships[id];
    const owned = player.fleet.filter((which) => which === id).length;
    const shop = (type, label) => action(label, type, 'outline',
      `data-ship="${id}" ${Rules.shipAllowed(game, player, { type, ship: id }) ? '' : 'disabled'}`);
    const reason = owned && !Rules.shipAllowed(game, player, {type:'shipSell',ship:id})
      ? player.fleet.length <= 1 ? '航海には船が1隻必要です。'
        : Rules.hold(player) - ship.cargo < Rules.load(player) ? '積荷を置くための空きが必要です。'
        : '終盤30ターンの売却制限中です。'
      : '';
    byId('ship-detail').innerHTML = `<h2 id="ship-heading">${ship.name} · 保有${owned}隻</h2>
      <p>速さ ${ship.speed} ／ 積荷 ${ship.cargo}個</p>
      <p>給料 ${money(ship.wage)} ／ 食料 ${money(ship.food)}</p>
      ${reason ? `<p class="aside-note">${reason}</p>` : ''}
      <div class="compact-actions">${shop('shipBuy', `${money(ship.cost)}で買う`)}
        ${owned ? shop('shipSell', `${money(ship.resale)}で売る`) : ''}</div>
      ${action('閉じる', 'close-ship', 'primary')}`;
    byId('ship-modal').showModal();
  }

  function describeOffer(offer, port) {
    if (offer.kind === 'cash') return money(offer.value);
    if (offer.kind === 'cargo') return `${Rules.name(offer.good)}産 ${World.ports[offer.good].good}${offer.value}個`;
    if (offer.kind === 'share') return `${Rules.name(port)}のシェア${offer.value}口`;
    return '受け渡しなし';
  }

  function offerForm(player, label) {
    const cargo = Object.entries(player.cargo).map(([id, qty]) => `<option value="cargo:${id}" data-limit="${qty}">${Rules.name(id)}産 ${World.ports[id].good}（${qty}個）</option>`).join('');
    const shares = Rules.share(player);
    return `<form id="offer-form" class="panel"><label>渡せるもの
      <select name="offerItem"><option value="none">受け渡しなし</option>
        ${player.cash > 0 ? `<option value="cash" data-limit="${player.cash}">現金（${money(player.cash)}）</option>` : ''}
        ${shares ? `<option value="share" data-limit="${shares}">この港のシェア（${shares}口）</option>` : ''}${cargo}
      </select></label>
      <label>数量 <input name="units" type="number" value="1" min="1" step="1" disabled required></label>
      <button type="submit" class="button button-primary">${label}</button></form>`;
  }

  function eventPanel(event) {
    const skip = action('見送る', 'event-skip');
    if (event.type === 'merchant') return { heading: '商船と出会った',
      content: `<p>${title(viewer)}の航路を商船が通ります。寄港してきた海域の噂を聞けます。</p>
      <div class="action-row">${action('商船から噂を聞く', 'event-listen', 'primary')}${skip}</div>` };
    const heading = `${Rules.name(event.port)}で出会った`;
    if (event.offer?.reply) return { heading, content: `<p>${title(viewer)}が渡すもの · ${describeOffer(event.offer.item, event.port)}</p>
      <p>相手が渡すもの · ${describeOffer(event.offer.reply, event.port)}</p>
      <div class="action-row">${action('双方の条件で取引を確定', 'accept', 'primary')}${skip}</div>` };
    const message = event.offer ? `<p>相手の提案 · ${describeOffer(event.offer.item, event.port)}</p>` : '<p>積荷、シェア、現金で交換を提案できます。</p>';
    return { heading, content: message + offerForm(game.players[viewer], event.offer ? '返答して携帯を渡す' : '取引を提案する') + skip };
  }

  command.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const key = button.dataset.action;
    if (key === 'open') return payAttention();
    if (key === 'event-listen') {
      const rumor = Rules.finishEvent(game, 'listen');
      commit(rumor);
      if (rumor?.source) showRumor(rumor);
      return;
    }
    if (key.startsWith('event-')) return commit(Rules.finishEvent(game, key.slice(6)));
    if (viewer === null) return;
    if (key === 'accept') return commit(Rules.acceptTrade(game, viewer), '積荷枠またはシェア上限を超えるため、取引できません。');
    if (key.startsWith('tab-')) { tab = key.slice(4); render(); return; }
    if (key === 'route') return selectPort(Number(button.dataset.port));
    if (key === 'ship-info') return showShip(Number(button.dataset.ship));
    if (key === 'close-ship') return byId('ship-modal').close();
    if (key === 'open-trade') return byId('trade-modal').showModal();
    if (key === 'close-trade') return byId('trade-modal').close();
    if (key === 'open-details') return byId('rumor-list').showModal();
    if (key === 'close-details') return byId('rumor-list').close();
    if (key === 'tavern') {
      const rumor = Rules.listenTavern(game, viewer);
      if (!rumor) return note('この寄港で聞ける噂は1件です。');
      button.textContent = 'この寄港で噂を聞いた';
      button.disabled = true;
      save();
      showRumor(rumor);
      return;
    }
    if (key === 'sell-all') {
      command.querySelectorAll('[data-origin]').forEach((input) => { input.value = input.max; });
      return priceSummary();
    }
    if (key === 'fill') {
      const form = byId('port-form');
      form.elements.buy.value = form.elements.buy.max;
      return priceSummary();
    }
    const order = key === 'depart' ? { type: 'sail', destination: selectedPort } : { type: key, ship: Number(button.dataset.ship) };
    commit(Rules.submit(game, viewer, order));
  });

  command.addEventListener('input', (event) => {
    const form = event.target.form;
    if (form?.id === 'port-form') priceSummary();
    if (form?.id === 'offer-form' && event.target.name === 'offerItem') {
      const item = form.elements.offerItem;
      const units = form.elements.units;
      units.disabled = item.value === 'none';
      units.max = item.selectedOptions[0].dataset.limit || 1;
      units.step = 1;
      units.min = units.step;
      units.value = Math.min(Number(units.max), 1);
    }
  });

  command.addEventListener('change', (event) => {
    if (event.target.id === 'destination') {
      selectPort(event.target.value === '' ? null : Number(event.target.value));
    }
  });

  command.addEventListener('submit', (event) => {
    event.preventDefault();
    const form = event.target;
    if (viewer === null) return;
    if (form.id === 'port-form') commit(Rules.submit(game, viewer, readOrder(form)));
    if (form.id === 'offer-form') {
      const [kind, good] = form.elements.offerItem.value.split(':');
      const offer = { kind, value: Number(form.elements.units.value), good: good === undefined ? null : Number(good) };
      const result = game.events[0].offer ? Rules.replyTrade(game, viewer, offer) : Rules.offerTrade(game, viewer, offer);
      commit(result, '渡せる数量を確認してください。');
    }
  });

  const setup = byId('setup-modal');
  const setupForm = byId('setup-form');
  const nameFields = [setupForm.elements.captainA, setupForm.elements.captainB];

  function openSetup() {
    byId('cancel-setup').hidden = needsSetup;
    byId('reset-note').hidden = needsSetup;
    for (const [id, field] of nameFields.entries()) {
      field.setCustomValidity('');
      field.value = needsSetup ? '' : game.players[id].name;
    }
    setup.showModal();
  }

  byId('show-rules').onclick = () => byId('rules-modal').showModal();
  byId('show-setup').onclick = openSetup;
  byId('cancel-setup').onclick = () => setup.close();
  setup.addEventListener('cancel', (event) => {
    if (needsSetup) event.preventDefault();
  });
  nameFields.forEach((field) => field.addEventListener('input', () => field.setCustomValidity('')));
  const mapCard = byId('chart-card');
  const mapModal = byId('map-modal');
  byId('expand-map').onclick = () => {
    byId('map-content').append(mapCard);
    mapModal.showModal();
  };
  byId('close-map').onclick = () => mapModal.close();
  mapModal.addEventListener('close', () => byId('play').prepend(mapCard));
  byId('world-view').onclick = () => chart.view('world');
  byId('ship-view').onclick = () => chart.view('ship');
  byId('zoom-in').onclick = () => chart.zoom(1.4);
  byId('zoom-out').onclick = () => chart.zoom(1 / 1.4);
  byId('origin-options').innerHTML = Rules.startingPorts.map((id) => `<option value="${id}">${Rules.name(id)}</option>`).join('');
  byId('round-options').innerHTML = Rules.lengths.map((length) => `<option value="${length}" ${length === 60 ? 'selected' : ''}>${length}ターン</option>`).join('');
  setupForm.onsubmit = (event) => {
    event.preventDefault();
    for (const field of nameFields) {
      if (!field.value.trim()) {
        field.setCustomValidity('船長の名前を入力してください。');
        field.reportValidity();
        return;
      }
    }
    const data = new FormData(setupForm);
    game = Rules.newGame(nameFields.map((field) => field.value), Number(data.get('rounds')), Number(data.get('origin')));
    needsSetup = false;
    viewer = null;
    setup.close();
    commit(true);
  };

  render();
  if (needsSetup) openSetup();
  if (window.matchMedia('(max-width: 710px)').matches) chart.view('ship');
  if ('serviceWorker' in navigator && window.isSecureContext && location.protocol !== 'file:') {
    navigator.serviceWorker.register('./sw.js').catch(() => note('オフライン用の準備に失敗しました。接続した状態で遊べます。'));
  }
})();
