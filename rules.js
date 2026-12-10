const Rules = (() => {
  const version = 6;
  const period = 30;
  const gold = (value) => Math.round(value + 1e-9);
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
  const collateral = (player) => shipSum(player, 'resale');
  const credit = (player) => Math.max(0, collateral(player) - player.debt);

  function settlement(player, balance) {
    const limit = collateral(player);
    const borrowed = Math.min(credit(player), Math.max(0, -balance));
    const carried = Math.max(0, -balance - borrowed);
    let cash = Math.max(0, balance);
    const excessRepayment = Math.min(cash, Math.max(0, player.debt - limit));
    cash -= excessRepayment;
    const paid = Math.min(cash, player.unpaid);
    cash -= paid;
    const repayment = excessRepayment + Math.min(cash, player.debt - excessRepayment);
    return { borrowed, carried, paid, repayment, cash: cash - (repayment - excessRepayment),
      debt: player.debt + borrowed - repayment, unpaid: player.unpaid + carried - paid };
  }

  function recordSettlement(player, result) {
    if (result.borrowed) memo(player, `自動借入 ${result.borrowed}G。`);
    if (result.repayment) memo(player, `自動返済 ${result.repayment}G。`);
    if (result.carried) memo(player, `未払い ${result.carried}G を繰り越し。`);
    if (result.paid) memo(player, `未払い ${result.paid}G を精算。`);
    player.cash = result.cash;
    player.debt = result.debt;
    player.unpaid = result.unpaid;
  }

  function settle(player, net) {
    recordSettlement(player, settlement(player, player.cash + net));
  }
  const routeCache = new Map();

  function destinations(origin) {
    if (routeCache.has(origin)) return routeCache.get(origin);
    const unsettled = new Set(World.ports.map(({ id }) => id));
    const best = new Map([[origin, { port: origin, distance: 0, routes: [] }]]);
    while (unsettled.size) {
      const next = [...unsettled].map((id) => best.get(id)).filter(Boolean)
        .sort((a, b) => a.distance - b.distance)[0];
      if (!next) break;
      unsettled.delete(next.port);
      for (const edge of connections(next.port)) {
        const distance = next.distance + edge.steps;
        if (distance < (best.get(edge.to)?.distance ?? Infinity)) {
          best.set(edge.to, { port: edge.to, distance, routes: [...next.routes, edge.index] });
        }
      }
    }
    const result = [...best.values()].filter(({port}) => port !== origin)
      .sort((a,b) => a.distance - b.distance || a.port - b.port);
    routeCache.set(origin,result);
    return result;
  }

  // Route IDs remain stable so old active voyages retain their destinations.
  const oldRouteSteps = [8, 1, 8, 3, 4, 5, 11, 11, 6, 5, 27, 6, 16, 10, 13, 7, 18, 11, 4, 6, 18, 3, 6, 2, 15, 13, 2, 13, 17, 9, 2, 19, 1, 16, 10, 40, 6, 100];

  function remapTravel(travel) {
    if (!travel) return;
    const steps = World.routes[travel.route].steps;
    const ratio = travel.moved / oldRouteSteps[travel.route];
    travel.moved = Math.min(steps - 1, Math.max(0, Math.floor(steps * ratio)));
  }

  function shiftPrices(game) {
    game.drift = game.drift.map((offset) => {
      game.priceSeed = (Math.imul(1664525, game.priceSeed) + 1013904223) >>> 0;
      const step = Math.floor(game.priceSeed / 4294967296 * 3) - 1;
      return Math.min(8, Math.max(-8, offset + step));
    });
  }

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
      version, rounds, turn: 0, seed, priceSeed: (seed ^ 0xa17c9e25) >>> 0, drift: World.ports.map(() => 0), players: names.map((label, id) => ({
        name: label.trim().slice(0, 16) || `船長${id + 1}`,
        port: origin, travel: null, dock: false, cash: 80, debt: 0, unpaid: 0, fleet: [0],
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

  const priceFactor = (game, port) => localFactor(game, port) * (1 + (game.drift?.[port] ?? 0) / 100);
  const buyPrice = (game, port) => gold(World.ports[port].buy * priceFactor(game, port));

  function salePrice(game, origin, port) {
    const trendy = game.market.trend === origin && World.ports[port].region === game.market.region;
    return gold(World.ports[origin].sell[port] * priceFactor(game, port) * (trendy ? 2 : 1));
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
    const previous = player.rumors.findIndex((old) =>
      old.cycle === rumor.cycle && old.port === rumor.port && old.good === rumor.good);
    if (previous >= 0) {
      if (player.rumors[previous].turn > rumor.turn) return;
      player.rumors.splice(previous, 1);
    }
    player.rumors.unshift(rumor);
    player.rumors.splice(18);
  }

  function listenTavern(game, id) {
    const player = game.players[id];
    if (!player || player.travel || player.heard || game.pending[id] || game.events.length || game.finished) return false;
    player.heard = true;
    return rumorAt(game, player, player.port, '酒場');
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
    const available = player.cash + credit(player);
    const access = rank > 0 || (buysShare && rate !== undefined && available >= fee);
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
    const budget = available + revenue - fee;
    const max = access ? Math.max(0, Math.min(
      hold(player) - load(player) + quantity,
      Math.floor(budget / price),
      6 * (rank + Number(buysShare)),
    )) : 0;
    const balance = player.cash + revenue - fee - price * buy;
    const after = settlement(player, balance);
    return { ...after, max, revenue, fee, price, access,
      ok: buy <= max && (access || quantity === 0) && (!buysShare || (rate !== undefined && budget >= 0)) && !after.carried };
  }

  function cargoCost(player, origin, amount) {
    return gold(count(player.basis, origin) * amount / count(player.cargo, origin));
  }

  function shiftCargo(player, origin, amount, incomingBasis = 0) {
    const units = count(player.cargo, origin);
    const cost = count(player.basis, origin);
    const removedCost = amount < 0 ? cargoCost(player, origin, -amount) : 0;
    if (units + amount === 0) {
      delete player.cargo[origin];
      delete player.basis[origin];
    } else {
      player.cargo[origin] = units + amount;
      player.basis[origin] = amount < 0 ? cost - removedCost : cost + incomingBasis;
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
    recordSettlement(player, quote);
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
      const plan = destinations(player.port).find(({ port }) => port === order.destination);
      const [route, ...remaining] = plan.routes;
      const link = connections(player.port).find(({ index }) => index === route);
      player.travel = { route, from: player.port, to: link.to, moved: 0, goal: plan.port, remaining };
    } else if (order.type === 'discover') {
      const card = World.discoveries[player.port];
      if (!Object.hasOwn(game.discoveries, player.port)) {
        game.discoveries[player.port] = id;
        settle(player, card.reward);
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
        settle(player, ship.resale);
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
      case 'sail': valid = destinations(player.port).some(({ port }) => port === order.destination); break;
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
    const moves = [];
    const velocity = speed(player);
    let used = 0;
    while (player.travel && used < velocity) {
      const leg = player.travel;
      const route = World.routes[leg.route];
      const start = leg.moved;
      const stride = Math.min(velocity - used, route.steps - start);
      leg.moved += stride;
      moves.push({ route: leg.route, from: leg.from, start, moved: leg.moved,
        t0: used / velocity, t1: (used + stride) / velocity });
      used += stride;
      if (leg.moved < route.steps) break;
      if (leg.remaining?.length) {
        const [next, ...remaining] = leg.remaining;
        const link = connections(leg.to).find(({ index }) => index === next);
        player.travel = { route: next, from: leg.to, to: link.to, moved: 0, goal: leg.goal, remaining };
      } else {
        player.port = leg.to;
        player.travel = null;
        player.dock = true;
        player.heard = false;
      }
    }
    return moves;
  }

  function crossed(a, b) {
    if (a.route !== b.route || a.from === b.from) return false;
    const start = Math.max(a.t0, b.t0);
    const end = Math.min(a.t1, b.t1);
    if (end < start) return false;
    const steps = World.routes[a.route].steps;
    const position = (move, time) => move.start + (move.moved - move.start) * (time - move.t0) / (move.t1 - move.t0);
    const at = (time) => position(a, time) + position(b, time);
    return at(start) < steps && at(end) >= steps;
  }

  function encounter(game, movements) {
    const [a, b] = game.players;
    const current = !a.travel && !b.travel && a.port === b.port ? a.port : null;
    if (current !== null && current !== game.together) {
      game.events.push({ type: 'meet', port: current, offer: null });
    }
    game.together = current;
    if (movements[0].some((first) => movements[1].some((second) => crossed(first, second)))) {
      game.events.push({ type: 'cross' });
    }
    movements.forEach((moves, id) => {
      if (moves.length && game.players[id].travel && random(game, 9) === 0) {
        game.events.push({ type: 'merchant', id, port: game.players[id].travel.to, market: game.market, drift: game.drift });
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
        let net = 0;
        if (boundary && player.debt > 0) {
          const interest = gold(player.debt / 10);
          net -= interest;
          if (interest) memo(player, `第${game.turn}ターンの利息 ${interest}G。`);
        }
        if (game.turn % 10 === 0) {
          const food = shipSum(player, 'food');
          net -= food;
          memo(player, `第${game.turn}ターンの食料代 ${food}G。`);
        }
        if (boundary) {
          const wages = shipSum(player, 'wage');
          const income = Object.values(player.shares).filter((rank) => rank === 5).length * 50;
          net += income - wages;
          memo(player, `第${game.turn}ターンの給料 ${wages}G・シェア収入 ${income}G。`);
        }
        if (game.turn % 10 === 0) settle(player, net);
      }
      if (boundary && game.turn < game.rounds) {
        game.market = market(game);
        game.events.push({ type: 'period' });
      }
      shiftPrices(game);
      if (game.turn >= game.rounds) {
        game.events = [];
        game.finished = true;
      }
    }
  }

  function heardOffer(game, listen) {
    const event = game.events[0];
    if (event?.type !== 'merchant') return false;
    const asOf = { turn: game.turn - 1, market: event.market || game.market, drift: event.drift ?? game.drift };
    const rumor = listen ? rumorAt(game, game.players[event.id], event.port, '商船', asOf) : null;
    game.events.shift();
    advance(game);
    return rumor ?? true;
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
    if (kind === 'cash') return value <= player.cash && Number.isSafeInteger(value);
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
      ? cargoCost(players[index], offer.good, offer.value) : 0);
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
      if (offer.kind === 'cash') settle(receiver, offer.value);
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
      return { id, cash: player.cash, fleet, cargo, shares, regions, debt: -player.debt, unpaid: -player.unpaid,
        total: player.cash + fleet + cargo + shares + regions - player.debt - player.unpaid };
    });
  }

  return { version, period, lengths, startingPorts, newGame, name, hold, load, speed, share, connections, destinations, remapTravel,
    gold, collateral, credit, listenTavern,
    buyPrice, salePrice, nextShareCost, portQuote, shipAllowed, submit, finishEvent, offerTrade, replyTrade, acceptTrade, standings };
})();
