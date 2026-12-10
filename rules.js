const Rules = (() => {
  const version = 3;
  const period = 30;
  const lengths = Array.from({ length: 20 }, (_, index) => (index + 1) * period);
  const startingPorts = [3, 2, 4, 12, 22, 26, 30, 35];

  const name = (id) => World.ports[id].name;
  const count = (table, id) => table[id] || 0;
  const sum = (items) => Object.values(items).reduce((a, b) => a + b, 0);
  const shipSum = (player, field) => player.fleet.reduce((total, id) => total + World.ships[id][field], 0);
  const hold = (player) => shipSum(player, 'cargo');
  const load = (player) => sum(player.cargo);
  const speed = (player) => Math.min(...player.fleet.map((id) => World.ships[id].speed));
  const share = (player, port = player.port) => count(player.shares, port);
  const connections = (port) => World.routes.flatMap(({ a, b, steps }, index) => {
    if (a === port) return [{ index, to: b, steps }];
    if (b === port) return [{ index, to: a, steps }];
    return [];
  });
  const cycle = (game) => Math.floor(game.turn / period);

  function random(game, limit) {
    game.seed = (Math.imul(1664525, game.seed) + 1013904223) >>> 0;
    return Math.floor(game.seed / 4294967296 * limit);
  }

  function market(game) {
    const ports = World.ports.map(({ id }) => id);
    const take = () => ports.splice(random(game, ports.length), 1)[0];
    return { boom: take(), slump: [take(), take()], trend: random(game, World.ports.length), region: random(game, World.regions.length) };
  }

  function newGame(names, rounds = 60, origin = 3, seed = Date.now() >>> 0) {
    const game = {
      version, rounds, turn: 0, seed, players: names.map((label, id) => ({
        name: label.trim().slice(0, 16) || `船長${id + 1}`,
        port: origin, travel: null, dock: false, cash: 80, fleet: [0],
        shares: { [origin]: 1 }, cargo: {}, basis: {}, rumors: [], heard: false, log: [],
      })),
      pending: [null, null], events: [], discoveries: {}, together: origin, finished: false,
    };
    game.market = market(game);
    return game;
  }

  function localFactor(game, port) {
    if (game.market.boom === port) return 1.5;
    return game.market.slump.includes(port) ? 0.5 : 1;
  }

  const buyPrice = (game, port) => World.ports[port].buy * localFactor(game, port);

  function salePrice(game, origin, port) {
    const trendy = game.market.trend === origin && World.ports[port].region === game.market.region;
    return World.ports[origin].sell[port] * localFactor(game, port) * (trendy ? 2 : 1);
  }

  function memo(player, message) {
    player.log.unshift(message);
    player.log.splice(15);
  }

  function rumorAt(game, player, port, source, asOf = game) {
    const options = source === '酒場'
      ? [port, ...connections(port).map(({ to }) => to)]
      : [port, ...World.ports.filter((p) => p.region === World.ports[port].region).map(({ id }) => id)];
    const candidates = [...new Set(options)].filter((candidate) =>
      !player.rumors.some((rumor) => rumor.port === candidate && rumor.cycle === cycle(asOf)));
    const news = candidates.filter((candidate) => localFactor(asOf, candidate) !== 1 ||
      World.ports[candidate].region === asOf.market.region);
    const pick = news.length ? news : candidates.length ? candidates : options;
    const target = pick[random(game, pick.length)];
    const situation = localFactor(asOf, target);
    const good = World.ports[target].region === asOf.market.region ? asOf.market.trend : player.port;
    const rumor = {
      source, turn: asOf.turn + 1, cycle: cycle(asOf), port: target, good,
      price: salePrice(asOf, good, target),
      note: situation === 1.5 ? '好景気' : situation === 0.5 ? '不景気'
        : World.ports[target].region === asOf.market.region ? '流行' : '最近の取引',
    };
    addRumor(player, rumor);
    return rumor;
  }

  function addRumor(player, rumor) {
    if (player.rumors.some((old) => old.cycle === rumor.cycle && old.port === rumor.port && old.good === rumor.good)) return;
    player.rumors.unshift(rumor);
    player.rumors.splice(18);
  }

  function nextShareCost(game, id) {
    const port = game.players[id].port;
    const opponent = game.players[1 - id];
    const pending = game.pending[1 - id];
    const reserved = opponent.port === port && pending?.type === 'port' && pending.share;
    const occupied = share(game.players[id], port) + share(opponent, port) + Number(Boolean(reserved));
    return World.shareCosts[occupied];
  }

  function portQuote(game, id, order, reservedFee) {
    const player = game.players[id];
    const rank = share(player);
    const rate = reservedFee ?? nextShareCost(game, id);
    const buysShare = Boolean(order.share);
    const fee = buysShare ? (rate ?? 0) : 0;
    const access = rank > 0 || (buysShare && rate !== undefined && player.cash >= fee);
    let quantity = 0;
    let revenue = 0;
    const buy = order.buy ?? 0;
    if (!Number.isSafeInteger(buy) || buy < 0) return null;
    for (const [origin, units] of Object.entries(order.sell || {})) {
      if (!Number.isSafeInteger(units) || units < 0 || units > count(player.cargo, origin)) return null;
      if (units) {
        quantity += units;
        if (access) revenue += units * salePrice(game, Number(origin), player.port);
      }
    }
    const price = buyPrice(game, player.port);
    const max = access ? Math.max(0, Math.min(
      hold(player) - load(player) + quantity,
      Math.floor((player.cash + revenue - fee) / price),
      6 * (rank + Number(buysShare)),
    )) : 0;
    const canPayForShare = !buysShare || (rate !== undefined && player.cash + revenue >= fee);
    return { max, revenue, fee, price, access, total: player.cash + revenue - fee - price * buy,
      ok: buy <= max && (access || quantity === 0) && canPayForShare };
  }

  function shiftCargo(player, origin, amount, incomingBasis = 0) {
    const units = count(player.cargo, origin);
    const cost = count(player.basis, origin);
    if (units + amount === 0) {
      delete player.cargo[origin];
      delete player.basis[origin];
    } else {
      player.cargo[origin] = units + amount;
      player.basis[origin] = amount < 0 ? cost * (units + amount) / units : cost + incomingBasis;
    }
  }

  function harbor(game, id, order) {
    const player = game.players[id];
    const quote = portQuote(game, id, order, order.shareFee);
    for (const [origin, units] of Object.entries(order.sell || {})) {
      if (units) shiftCargo(player, origin, -units);
    }
    if (order.buy) shiftCargo(player, player.port, order.buy, order.buy * quote.price);
    if (order.share) {
      player.shares[player.port] = share(player) + 1;
      memo(player, `${name(player.port)}のシェアを ${quote.fee}G で1口購入。`);
    }
    if (order.hear && !player.heard) {
      rumorAt(game, player, player.port, '酒場');
      player.heard = true;
    }
    player.cash = quote.total;
    player.dock = false;
    memo(player, `第${game.turn + 1}ターンに${name(player.port)}で寄港。残高 ${player.cash}G。`);
  }

  function shipAllowed(game, player, order) {
    const ship = World.ships[order.ship];
    if (!ship) return false;
    if (order.type === 'shipBuy') return player.cash >= ship.cost;
    return player.fleet.includes(order.ship) && player.fleet.length > 1 &&
      hold(player) - ship.cargo >= load(player) && (game.rounds < 150 || game.rounds - game.turn > period);
  }

  function act(game, id, order) {
    const player = game.players[id];
    if (order.type === 'port') {
      harbor(game, id, order);
    } else if (order.type === 'sail') {
      const link = connections(player.port).find(({ index }) => index === order.route);
      player.travel = { route: link.index, from: player.port, to: link.to, moved: 0 };
    } else if (order.type === 'discover') {
      const card = World.discoveries[player.port];
      if (!Object.hasOwn(game.discoveries, player.port)) {
        game.discoveries[player.port] = id;
        player.cash += card.reward;
        memo(player, `${card.name}を発見。報奨金 ${card.reward}G。`);
      } else {
        memo(player, '同じターンにもう一人の船長が先に発見した。');
      }
    } else if (order.type === 'shipBuy' || order.type === 'shipSell') {
      const ship = World.ships[order.ship];
      if (order.type === 'shipBuy') {
        player.fleet.push(order.ship);
        player.cash -= ship.cost;
      } else {
        player.fleet.splice(player.fleet.indexOf(order.ship), 1);
        player.cash += ship.resale;
      }
    }
  }

  function submit(game, id, order) {
    const player = game.players[id];
    if (game.finished || game.events.length || !player || player.travel || game.pending[id]) return false;
    if (player.dock && order.type !== 'port') return false;
    let valid = false;
    let shareFee;
    switch (order.type) {
      case 'port': {
        const quote = portQuote(game, id, order);
        valid = Boolean(quote?.ok);
        shareFee = order.share ? quote?.fee : undefined;
        break;
      }
      case 'sail': valid = connections(player.port).some(({ index }) => index === order.route); break;
      case 'shipBuy': case 'shipSell': valid = shipAllowed(game, player, order); break;
      case 'discover': valid = Boolean(World.discoveries[player.port]) && !Object.hasOwn(game.discoveries, player.port); break;
      case 'wait': valid = true; break;
    }
    if (!valid) return false;
    game.pending[id] = structuredClone({ ...order, shareFee });
    advance(game);
    return true;
  }

  function travelOne(player) {
    if (!player.travel) return null;
    const leg = player.travel;
    const route = World.routes[leg.route];
    const start = leg.moved;
    leg.moved = Math.min(route.steps, leg.moved + speed(player));
    const movement = { ...leg, start };
    if (leg.moved >= route.steps) {
      player.port = leg.to;
      player.travel = null;
      player.dock = true;
      player.heard = false;
    }
    return movement;
  }

  function encounter(game, movements) {
    const [a, b] = game.players;
    const current = !a.travel && !b.travel && a.port === b.port ? a.port : null;
    if (current !== null && current !== game.together) {
      game.events.push({ type: 'meet', port: current, offer: null });
    }
    game.together = current;
    const [first, second] = movements;
    if (first && second && first.route === second.route && first.from !== second.from) {
      const total = World.routes[first.route].steps;
      if (first.start + second.start < total && first.moved + second.moved >= total) {
        game.events.push({ type: 'cross' });
      }
    }
    movements.forEach((movement, id) => {
      if (movement && game.players[id].travel && random(game, 9) === 0) {
        game.events.push({ type: 'merchant', id, port: movement.to });
      }
    });
  }

  function advance(game) {
    while (!game.finished && !game.events.length && game.players.every((p, id) => p.travel || game.pending[id])) {
      const orders = game.pending;
      game.pending = [null, null];
      // Rotate priority for the rare case of two simultaneous claims to a discovery.
      const first = game.turn % 2;
      for (const id of [first, 1 - first]) {
        if (orders[id]) act(game, id, orders[id]);
      }
      const movements = game.players.map(travelOne);
      encounter(game, movements);
      game.turn += 1;
      const boundary = game.turn % period === 0;
      for (const player of game.players) {
        if (game.turn % 10 === 0) {
          const food = shipSum(player, 'food');
          player.cash -= food;
          memo(player, `第${game.turn}ターンの食料代 ${food}G。`);
        }
        if (boundary) {
          const wages = shipSum(player, 'wage');
          const income = Object.values(player.shares).filter((rank) => rank === 5).length * 50;
          player.cash += income - wages;
          memo(player, `第${game.turn}ターンの給料 ${wages}G・シェア収入 ${income}G。`);
        }
      }
      if (boundary) {
        // Record reports at the crossing using the prices in effect at that moment.
        for (const event of game.events) {
          if (event.type === 'merchant' && !event.market) event.market = { ...game.market };
        }
        if (game.turn < game.rounds) {
          game.market = market(game);
          game.events.push({ type: 'period' });
        }
      }
      if (game.turn >= game.rounds) {
        game.events = [];
        game.finished = true;
      }
    }
  }

  function heardOffer(game, listen) {
    const event = game.events[0];
    if (event?.type !== 'merchant') return false;
    if (listen) {
      const asOf = { turn: game.turn - 1, market: event.market || game.market };
      rumorAt(game, game.players[event.id], event.port, '商船', asOf);
    }
    game.events.shift();
    advance(game);
    return true;
  }

  function finishEvent(game, choice = 'skip') {
    const event = game.events[0];
    if (!event) return false;
    if (event.type === 'merchant') return heardOffer(game, choice === 'listen');
    if (event.type === 'cross' && choice === 'share') {
      const rumors = game.players.map((player) => player.rumors[0]);
      rumors.forEach((rumor, id) => {
        if (rumor) addRumor(game.players[1 - id], { ...rumor, source: '相手船長' });
      });
    }
    game.events.shift();
    advance(game);
    return true;
  }

  function offerValid(game, id, offer) {
    const meet = game.events[0];
    const player = game.players[id];
    if (meet?.type !== 'meet' || !player || !offer || !['none', 'cash', 'cargo', 'share'].includes(offer.kind)) return false;
    const { kind, value, good } = offer;
    if (kind === 'none') return true;
    if (!Number.isFinite(value) || value <= 0) return false;
    if (kind === 'cash') return value <= player.cash && Number.isSafeInteger(value * 4);
    if (!Number.isSafeInteger(value)) return false;
    if (kind === 'cargo') return Number.isSafeInteger(good) && value <= count(player.cargo, good);
    return value <= share(player, meet.port);
  }

  function offerTrade(game, id, offer) {
    const event = game.events[0];
    if (event?.offer || !offerValid(game, id, offer)) return false;
    event.offer = { id, item: structuredClone(offer) };
    return true;
  }

  function replyTrade(game, id, offer) {
    const event = game.events[0];
    if (!event?.offer || event.offer.reply || event.offer.id === id || !offerValid(game, id, offer)) return false;
    event.offer.reply = structuredClone(offer);
    return true;
  }

  function acceptTrade(game, id) {
    const event = game.events[0];
    if (event?.type !== 'meet' || event.offer?.id !== id || !event.offer.reply ||
      !offerValid(game, id, event.offer.item) || !offerValid(game, 1 - id, event.offer.reply)) return false;
    const offers = id === 0 ? [event.offer.item, event.offer.reply] : [event.offer.reply, event.offer.item];
    if (offers.every(({ kind }) => kind === 'none')) return false;
    const players = game.players;
    const cargoDelta = (offer) => offer.kind === 'cargo' ? offer.value : 0;
    const shareDelta = (offer) => offer.kind === 'share' ? offer.value : 0;
    const basis = offers.map((offer, index) => offer.kind === 'cargo'
      ? count(players[index].basis, offer.good) * offer.value / count(players[index].cargo, offer.good) : 0);
    for (const [index, who] of players.entries()) {
      if (load(who) - cargoDelta(offers[index]) + cargoDelta(offers[1 - index]) > hold(who)) return false;
      if (share(who, event.port) - shareDelta(offers[index]) + shareDelta(offers[1 - index]) > 5) return false;
    }
    for (const [index, offer] of offers.entries()) {
      const payer = players[index];
      if (offer.kind === 'cargo') shiftCargo(payer, offer.good, -offer.value);
      if (offer.kind === 'cash') payer.cash -= offer.value;
      if (offer.kind === 'share') {
        payer.shares[event.port] -= offer.value;
        if (!payer.shares[event.port]) delete payer.shares[event.port];
      }
    }
    for (const [index, offer] of offers.entries()) {
      const receiver = players[1 - index];
      if (offer.kind === 'cargo') shiftCargo(receiver, offer.good, offer.value, basis[index]);
      if (offer.kind === 'cash') receiver.cash += offer.value;
      if (offer.kind === 'share') receiver.shares[event.port] = share(receiver, event.port) + offer.value;
      memo(receiver, `${name(event.port)}で船長同士の取引が成立した。`);
    }
    return finishEvent(game);
  }

  function standings(game) {
    return game.players.map((player, id) => {
      const fleet = shipSum(player, 'resale');
      const cargo = sum(player.basis);
      const shares = Object.values(player.shares).reduce((total, rank) => total + World.shareValues[rank - 1], 0);
      const regions = World.regions.reduce((bonus, region, index) => {
        const ports = World.ports.filter(({ region }) => region === index);
        const controlled = ports.filter((port) => share(player, port.id) > share(game.players[1 - id], port.id)).length;
        return bonus + (controlled > ports.length / 2 ? region.bonus : 0);
      }, 0);
      return { id, cash: player.cash, fleet, cargo, shares, regions, total: player.cash + fleet + cargo + shares + regions };
    });
  }

  return { version, period, lengths, startingPorts, newGame, name, hold, load, speed, share, connections,
    buyPrice, salePrice, nextShareCost, portQuote, shipAllowed, submit, finishEvent, offerTrade, replyTrade, acceptTrade, standings };
})();
