import { createStage } from './scene.js';
import {
  newPlayer, draw, groupBySlot, npcPickEquipment, choosePitchCards, chooseNpcAttack, chooseNpcDefenders,
  chooseNpcReaction, chooseNpcWeaponAttack, SINGLE_SLOTS,
} from './game.js';
import {
  applyReactionEffect, calculateCombatDamage, createCombatChain, createCombatLink as makeCombatLink,
  grantGoAgain, passCombatPriority,
} from './combat.js';
import {
  evaluateWeaponAttack, getCardAbility, isLegalWeaponLoadout,
} from './character-weapon-rules.js';

const $ = (s) => document.querySelector(s);
const state = {
  products: [], deckCache: new Map(), you: null, npc: null, stage: null,
  pickerIndex: { you: 0, npc: 0 }, pickerRender: { you: 0, npc: 0 }, pickerDirection: { you: '', npc: '' },
  tutorialSlides: [], tutorialIndex: 0, catalogError: '',
  humanBoard: null, resources: 0, actionPoints: 0, turnNumber: 0, turnTimer: null,
  pendingPlay: null, combatChain: null, firstGameTurn: true, npcResources: 0,
  pendingReaction: null, currentPlayer: null, phase: 'menu', opponentBoard: null,
  usedEquipment: new Set(), usedWeapons: new Set(), pitchedCostsThisTurn: [],
  npcPitchedCostsThisTurn: [], discardedCostThisTurn: 0, npcDiscardedCostThisTurn: 0,
  lightningPlayedThisTurn: false, npcLightningPlayedThisTurn: false, npcTurnIsFirst: false,
  tutorialMode: false, tutorialGuideKey: '', tutorialNpcNote: '',
};
const APP_ROOT = new URL('../', import.meta.url);
const PRODUCT_GROUPS_URL = 'https://api.cardvault.fabtcg.com/carddb/api/v1/product-groups-products/?page_size=150';
const PRODUCT_CARDS_URL = 'https://api.cardvault.fabtcg.com/carddb/api/v1/product-cards/';

async function fetchJson(url) {
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.json();
}

async function fetchProductGroups() {
  const groups = [];
  let next = PRODUCT_GROUPS_URL;
  while (next) {
    const page = await fetchJson(next);
    groups.push(...page.results);
    next = page.next;
  }
  return groups;
}

function productsFromGroups(groups) {
  return groups.flatMap((group) => {
    const chapter = group.group_name?.match(/^Silver Age Chapter ([1-3]) - /);
    const product = group.products?.find((entry) => entry.printed_language === 'en');
    if (!chapter || !product) return [];
    const chapterNumber = Number(chapter[1]);
    return [{
      chapter: chapterNumber,
      name: group.group_name,
      slug: product.slug,
      filename: product.slug.replace(/^silver-age-chapter-[1-3]-/, '') + '.json',
    }];
  }).sort((a, b) => a.chapter - b.chapter || a.name.localeCompare(b.name));
}

async function fetchProducts() {
  try {
    const products = productsFromGroups(await fetchProductGroups());
    if (!products.length) throw new Error('No Silver Age products were found in the catalog.');
    return products;
  } catch (error) {
    console.warn('Card Vault catalog unavailable; using saved catalog:', error);
    const backup = await fetchJson(new URL('data/decks/catalog.json', APP_ROOT));
    return backup.products;
  }
}

function toDeck(product, details) {
  const cards = details.cards || [];
  const imageUrl = (card) => card.print_id
    ? new URL(`assets/cards/${encodeURIComponent(card.print_id)}.webp`, APP_ROOT).href
    : undefined;
  const heroCard = cards.find((card) => /\bHero\b/i.test(card.printed_typebox || ''));
  if (!heroCard) throw new Error(`No hero card in ${product.slug}`);

  const typebox = (card) => card.printed_typebox || '';
  const numericValue = (value) => /^\d+$/.test(String(value ?? '').trim()) ? Number(value) : null;
  const rulesText = (card) => [
    card.rules_text, card.rulesText, card.printed_text, card.printed_effect, card.card_text,
  ].filter((value) => typeof value === 'string').join(' ');
  const equipmentCards = cards.filter((card) => /\b(Equipment|Weapon)\b/i.test(typebox(card)));
  const equipment = equipmentCards.map((card) => {
    const slot = typebox(card).match(/-\s*(Head|Chest|Arms|Legs)\s*$/i)?.[1]?.toLowerCase();
    return {
      name: card.printed_name,
      cardId: card.card_id,
      image: imageUrl(card),
      type: typebox(card),
      grip: typebox(card).match(/\b(1H|2H)\b/i)?.[1].toUpperCase() || null,
      offHand: /\bOff-Hand\b/i.test(typebox(card)),
      slot: /\b(Weapon|Off-Hand)\b/i.test(typebox(card)) ? 'weapon' : (slot || 'other'),
      defense: numericValue(card.printed_defense) || 0,
      goAgain: Boolean(card.goAgain || /\bgo again\b/i.test(rulesText(card))),
      combatRules: card.combatRules || {},
      ability: card.ability || getCardAbility(card.printed_name, typebox(card)),
      isEquipment: true,
    };
  });
  const allCards = cards.map((card) => ({
    cardId: card.card_id,
    printId: card.print_id,
    name: card.printed_name,
    type: typebox(card),
    image: imageUrl(card),
    pitch: Number(card.printed_pitch) || 0,
    cost: /^\d+$/.test(String(card.printed_cost ?? '').trim()) ? Number(card.printed_cost) : null,
    power: numericValue(card.printed_power) || 0,
    defense: numericValue(card.printed_defense) || 0,
    ability: card.ability || getCardAbility(card.printed_name, typebox(card)),
  }));

  const playableCards = cards
    .filter((card) => card !== heroCard && !equipmentCards.includes(card) && !/\bToken\b/i.test(typebox(card)))
    .map((card) => {
      const pitch = Number(card.printed_pitch) || 0;
      const printedCost = String(card.printed_cost ?? '').trim();
      return {
        cardId: card.card_id,
        name: card.printed_name,
        image: imageUrl(card),
        qty: 1,
        pitch,
        cost: numericValue(printedCost),
        power: numericValue(card.printed_power) || 0,
        defense: numericValue(card.printed_defense) || 0,
        type: typebox(card),
        attackAction: /\bAction\b.*\bAttack\b/i.test(typebox(card)),
        attackReaction: /\bAttack Reaction\b/i.test(typebox(card)),
        defenseReaction: /\bDefense Reaction\b/i.test(typebox(card)),
        goAgain: Boolean(card.goAgain || /\bgo again\b/i.test(rulesText(card))),
        combatRules: card.combatRules || {},
        ability: card.ability || getCardAbility(card.printed_name, typebox(card)),
        color: ({ 1: 'red', 2: 'yellow', 3: 'blue' })[pitch] || null,
      };
    });

  const stat = (value, fallback) => Number.parseInt(value, 10) || fallback;
  return {
    id: product.slug,
    name: product.name,
    chapter: product.chapter,
    source: `${PRODUCT_CARDS_URL}${product.slug}/`,
    hero: {
      name: heroCard.printed_name,
      image: imageUrl(heroCard),
      intellect: stat(heroCard.printed_intellect, 4),
      life: stat(heroCard.printed_life, 20),
      type: typebox(heroCard),
      ability: heroCard.ability || getCardAbility(heroCard.printed_name, typebox(heroCard)),
    },
    equipment,
    cards: playableCards,
    allCards,
    images: Object.fromEntries(cards.map((card) => [card.card_id, imageUrl(card)]).filter(([, image]) => image)),
  };
}

function fetchProductDetails(product) {
  if (!state.deckCache.has(product.slug)) {
    const request = (async () => {
      try {
        const details = await fetchJson(`${PRODUCT_CARDS_URL}${encodeURIComponent(product.slug)}/`);
        return toDeck(product, details);
      } catch (error) {
        console.warn(`Card Vault details unavailable for ${product.name}; using saved deck:`, error);
        const backupUrl = new URL(`data/decks/chapter-${product.chapter}/${product.filename}`, APP_ROOT);
        return toDeck(product, await fetchJson(backupUrl));
      }
    })();
    state.deckCache.set(product.slug, request);
  }
  return state.deckCache.get(product.slug);
}

function setMenuLocked(locked) {
  $('#menu').inert = locked;
  document.body.classList.toggle('modal-open', locked);
}

function showMenuScreen(screenId) {
  for (const id of ['game-selection', 'magic-coming-soon', 'main-menu', 'mode-menu', 'tutorial-screen', 'decklist-screen', 'hero-selection']) {
    $(`#${id}`).hidden = id !== screenId;
  }
  for (const id of ['#hud', '#turn-panel', '#quit', '#stage', '#initiative-status']) {
    $(id).hidden = true;
  }
}

function renderDeckCatalog() {
  const list = $('#deck-catalog-list');
  list.replaceChildren();
  $('#deck-catalog-status').textContent = state.products.length
    ? `${state.products.length} hero decks available`
    : state.catalogError || 'Loading deck lists...';

  for (const product of state.products) {
    const row = document.createElement('div');
    row.className = 'deck-row';
    const hero = document.createElement('button');
    hero.type = 'button';
    hero.className = 'deck deck-select';
    hero.append(document.createTextNode(product.name.replace(/^Silver Age Chapter [1-3] - /, '')));
    const chapter = document.createElement('small');
    chapter.textContent = `Chapter ${product.chapter}`;
    hero.append(chapter);
    hero.onclick = () => openDeckList(product);

    const view = document.createElement('button');
    view.type = 'button';
    view.className = 'deck-view';
    view.textContent = 'View deck list';
    view.onclick = () => openDeckList(product);
    row.append(hero, view);
    list.append(row);
  }
}

function renderTutorialSlide(index) {
  if (!state.tutorialSlides.length) return;
  state.tutorialIndex = Math.max(0, Math.min(index, state.tutorialSlides.length - 1));
  const section = state.tutorialSlides[state.tutorialIndex];
  const slide = $('#tutorial-slide');
  const title = document.createElement('h3');
  title.textContent = section.title;
  const summary = document.createElement('p');
  summary.textContent = section.summary;
  const points = document.createElement('ul');
  for (const point of section.points) {
    const item = document.createElement('li');
    item.textContent = point;
    points.append(item);
  }
  slide.replaceChildren(title, summary, points);
  $('#tutorial-progress').textContent = `${state.tutorialIndex + 1} / ${state.tutorialSlides.length}`;
  $('#tutorial-previous').disabled = state.tutorialIndex === 0;
  $('#tutorial-next').disabled = state.tutorialIndex === state.tutorialSlides.length - 1;
}

async function loadTutorial() {
  try {
    const tutorial = await fetchJson(new URL('data/how-to-play.json', APP_ROOT));
    state.tutorialSlides = tutorial.sections;
    renderTutorialSlide(0);
  } catch (error) {
    console.error('Could not load the how-to-play guide:', error);
    const message = document.createElement('p');
    message.textContent = 'The how-to-play guide could not be loaded.';
    $('#tutorial-slide').replaceChildren(message);
  }
}

async function loadDecks() {
  const status = $('#status');
  status.textContent = 'Loading Silver Age products...';
  try {
    state.products = await fetchProducts();
    status.textContent = `${state.products.length} Silver Age decks available. Choose both heroes.`;
    state.catalogError = '';
    $('#mode-silver-age').disabled = false;
    $('#mode-silver-age-tutorial').disabled = false;
  } catch (e) {
    state.catalogError = e.message;
    status.textContent = `${e.message} Check the browser console.`;
    status.classList.add('err');
  }
  renderDeckCatalog();
}

function movePicker(who, index, direction) {
  const previous = state.pickerIndex[who];
  const next = (index + state.products.length) % state.products.length;
  if (next === previous) return;
  state.pickerIndex[who] = next;
  state.pickerDirection[who] = direction || (next === (previous + 1) % state.products.length ? 'next' : 'previous');
  $('#start').disabled = true;
  $('#status').textContent = `Loading ${state.products[next].name}...`;
  renderList(who);
}

function renderDeckPreview(who, deck, product) {
  const preview = $(`#preview-${who}`);
  preview.replaceChildren();
  const heading = document.createElement('h3');
  heading.textContent = 'Deck preview';
  const cards = document.createElement('ul');
  cards.className = 'deck-preview-cards';
  for (const card of deck.cards.slice(0, 8)) {
    const item = document.createElement('li');
    item.textContent = card.name;
    cards.append(item);
  }
  const view = document.createElement('button');
  view.type = 'button';
  view.className = 'deck-view';
  view.textContent = 'View full deck';
  view.onclick = () => openDeckList(product);
  const choose = document.createElement('button');
  choose.type = 'button';
  choose.className = 'choose-hero';
  choose.textContent = `Choose ${who === 'you' ? 'your' : 'opponent'} hero`;
  choose.onclick = () => confirmHero(who, product);
  preview.append(heading, cards, choose, view);
}

function renderList(who) {
  if (!state.products.length) return;
  const index = state.pickerIndex[who];
  const token = ++state.pickerRender[who];
  const track = $(`#list-${who}`);
  const direction = state.pickerDirection[who];
  track.classList.remove('moving-next', 'moving-previous');
  if (direction) track.classList.add(`moving-${direction}`);
  state.pickerDirection[who] = '';
  track.onanimationend = (event) => {
    if (event.target.classList.contains('active')) track.classList.remove('moving-next', 'moving-previous');
  };
  const products = [-1, 0, 1].map((offset) => ({
    product: state.products[(index + offset + state.products.length) % state.products.length],
    offset,
  }));
  track.replaceChildren();

  for (const { product, offset } of products) {
    const slide = document.createElement('button');
    slide.type = 'button';
    slide.className = `hero-slide${offset === 0 ? ' active' : ''}`;
    slide.dataset.index = String(state.products.indexOf(product));
    slide.setAttribute('aria-label', `${product.name.replace(/^Silver Age Chapter [1-3] - /, '')}, Chapter ${product.chapter}`);
    const image = document.createElement('img');
    image.alt = '';
    image.loading = 'lazy';
    const placeholder = document.createElement('span');
    placeholder.className = 'hero-card-placeholder';
    placeholder.textContent = product.name.replace(/^Silver Age Chapter [1-3] - /, '');
    slide.append(image, placeholder);
    slide.onclick = () => {
      if (offset !== 0) {
        movePicker(who, Number(slide.dataset.index), offset < 0 ? 'previous' : 'next');
        return;
      }
      fetchProductDetails(product).then((deck) => {
        const heroCard = deck.allCards.find((card) => /\bHero\b/i.test(card.type)) || {
          name: deck.hero.name, type: 'Hero', image: deck.hero.image,
        };
        showCardPreview(heroCard);
      }).catch((error) => {
        console.error(`Could not preview ${product.name}:`, error);
        $('#status').textContent = `Could not preview ${product.name}.`;
      });
    };
    track.append(slide);

    fetchProductDetails(product).then((deck) => {
      if (token !== state.pickerRender[who]) return;
      image.src = deck.hero.image || '';
      image.alt = deck.hero.name;
      placeholder.hidden = true;
      if (offset === 0) {
        $(`#name-${who}`).textContent = deck.hero.name;
        $(`#chapter-${who}`).textContent = `Chapter ${product.chapter}`;
        renderDeckPreview(who, deck, product);
        $('#status').textContent = `${deck.hero.name} is ready to choose.`;
      }
    }).catch((error) => {
      if (token !== state.pickerRender[who]) return;
      console.error(`Could not load ${product.name}:`, error);
      if (offset === 0) {
        $(`#name-${who}`).textContent = product.name.replace(/^Silver Age Chapter [1-3] - /, '');
        $(`#chapter-${who}`).textContent = `Chapter ${product.chapter}`;
        $('#status').textContent = `Could not load ${product.name} from Card Vault or the saved backup.`;
      }
    });
  }

  const preloadIndex = (index + (direction === 'previous' ? -2 : 2) + state.products.length) % state.products.length;
  const preloadProduct = state.products[preloadIndex];
  fetchProductDetails(preloadProduct).then((deck) => {
    if (!deck.hero.image) return;
    const preload = new Image();
    preload.src = deck.hero.image;
  }).catch(() => {});
}

async function confirmHero(who, product) {
  try {
    const deck = await fetchProductDetails(product);
    state[who] = deck;
    if (who === 'you') {
      $('#picker-you').hidden = true;
      $('#picker-npc').hidden = false;
      renderList('npc');
      $('#status').textContent = 'Your hero is set. Choose the opponent hero.';
      return;
    }
    $('#picker-npc').hidden = true;
    $('#selection-summary').hidden = false;
    $('#selected-you').textContent = state.you.hero.name;
    $('#selected-npc').textContent = deck.hero.name;
    $('#start').disabled = false;
    $('#status').textContent = 'Both heroes are ready.';
  } catch (error) {
    console.error(`Could not select ${product.name}:`, error);
    $('#status').textContent = `Could not load ${product.name} from Card Vault or the saved backup.`;
  }
}

for (const who of ['you', 'npc']) {
  $(`#previous-${who}`).onclick = () => movePicker(who, state.pickerIndex[who] - 1, 'previous');
  $(`#next-${who}`).onclick = () => movePicker(who, state.pickerIndex[who] + 1, 'next');

  const viewport = $(`#viewport-${who}`);
  let dragStartX = null;
  let suppressClick = false;
  viewport.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    dragStartX = event.clientX;
  });
  viewport.addEventListener('pointerup', (event) => {
    if (dragStartX === null) return;
    const distance = event.clientX - dragStartX;
    dragStartX = null;
    if (Math.abs(distance) < 42) return;
    suppressClick = true;
    movePicker(who, state.pickerIndex[who] + (distance < 0 ? 1 : -1));
    setTimeout(() => { suppressClick = false; }, 0);
  });
  viewport.addEventListener('pointercancel', () => { dragStartX = null; });
  viewport.addEventListener('click', (event) => {
    if (!suppressClick) return;
    event.preventDefault();
    event.stopPropagation();
    suppressClick = false;
  }, true);
}

async function openDeckList(product) {
  try {
    const deck = await fetchProductDetails(product);
    const dialog = $('#deck-list');
    const grid = $('#deck-list-cards');
    $('#deck-list-title').textContent = deck.name;
    grid.replaceChildren();

    for (const card of deck.allCards) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'deck-card';
      const image = document.createElement('img');
      image.src = card.image;
      image.alt = card.name;
      image.loading = 'lazy';
      const caption = document.createElement('span');
      caption.textContent = card.name;
      button.append(image, caption);
      button.onclick = () => showCardPreview(card);
      grid.append(button);
    }

    dialog.addEventListener('close', () => setMenuLocked(false), { once: true });
    setMenuLocked(true);
    dialog.showModal();
  } catch (error) {
    console.error(`Could not open ${product.name}:`, error);
    $('#status').textContent = `Could not load ${product.name} from Card Vault or the saved backup.`;
  }
}

function showCardPreview(card) {
  const preview = $('#card-preview');
  const image = $('#card-preview-image');
  image.src = card.image;
  image.alt = card.name;
  $('#card-preview-name').textContent = card.name;
  $('#card-preview-type').textContent = card.type;
  if (!preview.open) {
    if (!$('#deck-list').open) setMenuLocked(true);
    preview.showModal();
  }
}

function closeCardPreview() {
  const preview = $('#card-preview');
  if (preview.open) preview.close();
  $('#card-preview-image').style.transform = '';
}

// Ask the player which equipment to bring. One piece per armour slot; weapons/other can be multiple.
function choosePlaymat() {
  const dialog = $('#playmat-settings');
  return new Promise((resolve) => {
    dialog.addEventListener('close', () => {
      setMenuLocked(false);
      if (dialog.returnValue !== 'continue') {
        resolve(null);
        return;
      }
      const file = $('#playmat-image').files?.[0];
      resolve({
        showZones: $('#show-playmat-zones').checked,
        imageUrl: file ? URL.createObjectURL(file) : '',
      });
    }, { once: true });
    setMenuLocked(true);
    dialog.showModal();
  });
}

function chooseEquipment(deck) {
  const dialog = $('#equip');
  const box = $('#equip-groups');
  box.innerHTML = '';
  for (const { slot, items } of groupBySlot(deck.equipment)) {
    const single = SINGLE_SLOTS.includes(slot);
    const weaponZones = deck.hero.ability?.ability === 'weapon-zone-and-high-cost-bonus' ? 1 : 2;
    const oneHanded = items.map((item, index) => item.grip !== '2H' ? index : -1).filter((index) => index >= 0);
    const twoHanded = items.map((item, index) => item.grip === '2H' ? index : -1).filter((index) => index >= 0);
    const defaults = [];
    if (slot === 'weapon') {
      const legalPair = oneHanded.flatMap((first, index) =>
        oneHanded.slice(index + 1).map((second) => [first, second]))
        .find((pair) => isLegalWeaponLoadout(pair.map((index) => items[index]), weaponZones));
      const firstTwoHanded = twoHanded.find((index) =>
        isLegalWeaponLoadout([items[index]], weaponZones));
      defaults.push(...(legalPair || (firstTwoHanded === undefined ? [] : [firstTwoHanded])));
      if (!defaults.length && oneHanded.length) defaults.push(oneHanded[0]);
    }
    const g = document.createElement('div');
    g.className = 'group';
    g.innerHTML = `<h3>${slot}</h3>`;
    items.forEach((item, i) => {
      const id = `eq-${slot}-${i}`;
      g.insertAdjacentHTML('beforeend',
        `<label for="${id}"><input id="${id}" name="${slot}" type="${single ? 'radio' : 'checkbox'}" value="${i}" ${slot === 'weapon' ? `data-grip="${item.grip === '2H' ? '2H' : '1H'}" data-off-hand="${item.offHand}"` : ''} ${single && i === 0 ? 'checked' : ''} ${defaults.includes(i) ? 'checked' : ''}>${item.name}</label>`);
    });
    if (slot === 'weapon') {
      const inputs = [...g.querySelectorAll('input[name="weapon"]')];
      const weaponFor = (input) => ({
        grip: input.dataset.grip,
        offHand: input.dataset.offHand === 'true',
      });
      const updateWeaponOptions = () => {
        const selected = inputs.filter((input) => input.checked);
        for (const input of inputs) {
          input.disabled = !input.checked &&
            !isLegalWeaponLoadout([...selected.map(weaponFor), weaponFor(input)], weaponZones);
        }
      };
      inputs.forEach((input) => input.addEventListener('change', () => {
        if (input.checked && !isLegalWeaponLoadout(inputs.filter((other) => other.checked).map(weaponFor), weaponZones)) {
          input.checked = false;
        }
        updateWeaponOptions();
      }));
      updateWeaponOptions();
    }
    g.dataset.slot = slot;
    box.append(g);
  }
  return new Promise((resolve) => {
    dialog.addEventListener('close', () => {
      setMenuLocked(false);
      const picked = [];
      for (const { slot, items } of groupBySlot(deck.equipment)) {
        box.querySelectorAll(`input[name="${slot}"]:checked`).forEach((inp) => picked.push(items[+inp.value]));
      }
      resolve(picked);
    }, { once: true });
    setMenuLocked(true);
    dialog.showModal();
  });
}

async function startGame() {
  state.tutorialGuideKey = '';
  state.tutorialNpcNote = '';
  const matOptions = await choosePlaymat();
  if (!matOptions) return;
  const youEquip = await chooseEquipment(state.you);
  const npcWeaponZones = state.npc.hero.ability?.ability === 'weapon-zone-and-high-cost-bonus' ? 1 : 2;
  const npcEquip = npcPickEquipment(state.npc.equipment, npcWeaponZones);
  $('#menu').hidden = true;
  for (const id of ['#stage', '#initiative-status']) $(id).hidden = false;
  state.stage ||= createStage($('#stage'), new URL('../card-back.jpg', import.meta.url).href);
  state.stage.setPlaymatOptions(matOptions);
  state.stage.resize();
  state.stage.reset();

  const rolls = await state.stage.rollInitiative((status) => { $('#initiative-status').textContent = status; });
  $('#initiative-status').textContent = `You rolled ${rolls.you}; NPC rolled ${rolls.npc}. ${rolls.first} goes first.`;
  await new Promise((resolve) => setTimeout(resolve, 1600));
  $('#initiative-status').hidden = true;
  state.stage.clearInitiativeDice();
  for (const id of ['#hud', '#turn-panel', '#quit']) $(id).hidden = false;

  const you = newPlayer(state.you, youEquip);
  const npc = newPlayer(state.npc, npcEquip);
  draw(you);
  draw(npc);
  state.opponentBoard = state.stage.deal(-1, npc, { showHand: false });
  state.you = you;
  state.npc = npc;
  state.resources = 0;
  state.npcResources = 0;
  state.actionPoints = 0;
  state.turnNumber = 0;
  state.pendingPlay = null;
  state.pendingReaction = null;
  state.combatChain = null;
  state.firstGameTurn = true;
  state.currentPlayer = null;
  state.npcTurnIsFirst = false;
  state.phase = 'setup';
  state.usedEquipment.clear();
  state.humanBoard = state.stage.deal(1, you, {
    showHand: true,
    onAction: handleCardDrop,
  });
  updatePlayerHud();

  if (rolls.first === 'NPC') {
    beginNpcTurn(true);
  } else {
    beginHumanTurn();
  }
}

function updatePlayerHud() {
  const line = (player, label) =>
    `<div><strong>${label}: ${player.hero.name}</strong><small>Life ${player.life} - Hand ${player.hand.length} - Deck ${player.library.length}</small></div>`;
  $('#hud').innerHTML = line(state.npc, 'Opponent') + line(state.you, 'You');
  const resourceOwner = state.phase === 'reaction'
    ? state.combatChain?.priority
    : state.phase === 'reaction-payment' ? 'you' : state.currentPlayer;
  const resources = resourceOwner === 'npc' ? state.npcResources : state.resources;
  $('#resource-count').textContent = `Resources: ${resources}`;
  $('#action-points').textContent = `Action Points: ${state.actionPoints}`;
  updateWeaponControls();
  updateCombatHud();
  updateTutorialCoach();
}

function updateWeaponControls() {
  const select = $('#weapon-choice');
  const button = $('#activate-weapon');
  const weapons = state.you?.equipment.filter((item) =>
    item.slot === 'weapon' && item.ability?.activation === 'attack') || [];
  select.replaceChildren(...weapons.map((weapon) => {
    const option = document.createElement('option');
    option.value = weapon.cardId;
    option.textContent = weapon.name;
    option.disabled = state.usedWeapons.has(weapon.cardId);
    return option;
  }));
  const canAct = state.phase === 'action' && state.currentPlayer === 'you' &&
    state.actionPoints > 0 && state.combatChain?.attacker !== 'npc' && weapons.length > 0;
  select.hidden = !canAct;
  button.hidden = !canAct;
  button.disabled = !weapons.some((weapon) => !state.usedWeapons.has(weapon.cardId));
}

function updateCombatHud() {
  const chain = state.combatChain;
  const phase = state.phase;
  const link = chain?.currentLink || (phase === 'resolution' ? chain?.resolvedLink : null);
  $('#turn-panel').hidden = phase === 'menu';
  const actionPointPhases = ['action', 'payment', 'resolution'];
  const resourcePhases = ['action', 'payment', 'reaction', 'reaction-payment'];
  $('#action-points').hidden = !actionPointPhases.includes(phase);
  $('#resource-count').hidden = !resourcePhases.includes(phase);

  const combatPhases = ['attack', 'defend', 'reaction', 'reaction-payment', 'damage', 'resolution'];
  const { attackPower = 0, defense = 0, damage = 0 } = link
    ? calculateCombatDamage(link)
    : {};
  let summary = '';
  let showDefenseTally = false;
  if (chain && phase === 'action' && !link) {
    summary = `Open chain: ${chain.links.length} link${chain.links.length === 1 ? '' : 's'}`;
  } else if (chain && link && combatPhases.includes(phase)) {
    const number = chain.links.length;
    if (phase === 'damage') {
      summary = `Damage: ${attackPower} - ${defense} = ${damage}`;
    } else if (phase === 'resolution') {
      summary = `Link ${number} resolved${link.goAgain ? ' · Go Again' : ''}`;
    } else if (phase === 'defend' || phase === 'reaction' || phase === 'reaction-payment') {
      showDefenseTally = phase === 'defend' || phase === 'reaction' || phase === 'reaction-payment';
      const needsDefense = Math.max(0, attackPower - defense);
      const defenseSummary = needsDefense
        ? `Defending ${defense} / ${attackPower} · ${needsDefense} more to block · ${damage} damage`
        : `Defending ${defense} / ${attackPower} · Fully blocked · 0 damage`;
      summary = phase === 'defend'
        ? defenseSummary
        : `${defenseSummary} · ${phase === 'reaction-payment' ? 'Paying for reaction' : `${chain.priority === 'you' ? 'Your' : "NPC's"} priority`}`;
    } else {
      summary = `Attack · Link ${number} · ${attackPower} power`;
    }
  }
  const combatStatus = $('#combat-status');
  combatStatus.hidden = !summary;
  combatStatus.classList.toggle('defense-tally', showDefenseTally);
  combatStatus.textContent = summary;
  $('#toggle-go-again').hidden = !link || chain.attacker !== 'you' ||
    !['attack', 'defend', 'reaction', 'reaction-payment'].includes(state.phase);
  $('#toggle-go-again').textContent = link?.goAgain ? 'Remove Go Again' : 'Grant Go Again';
  $('#pass-priority').hidden = state.phase !== 'reaction' || chain?.priority !== 'you';
  $('#close-chain').hidden = state.phase !== 'action' || chain?.attacker !== 'you';
  $('#confirm-defense').hidden = state.phase !== 'defend' || chain?.attacker !== 'npc';
  $('#end-turn').hidden = state.phase !== 'action' || state.currentPlayer !== 'you';
}

function rejectCardDrop(message) {
  $('#turn-status').textContent = message;
  return { accepted: false };
}

function getReactionRule(card) {
  if (card.combatRules?.attackPower || card.combatRules?.onHitDiscard || card.combatRules?.defense) {
    return {
      attackPower: Number(card.combatRules.attackPower) || 0,
      requiresAttackCost: Number(card.combatRules.requiresAttackCost) || 0,
      onHitDiscard: Boolean(card.combatRules.onHitDiscard),
      defense: Number(card.combatRules.defense) || 0,
    };
  }
  if (card.name.toLowerCase() === 'pummel' && card.attackReaction) {
    return { attackPower: 4, requiresAttackCost: 2, onHitDiscard: true };
  }
  if (card.defenseReaction && (card.defense || 0) > 0) {
    return { defense: card.defense };
  }
  return null;
}

function getLegalHumanReactions(chain = state.combatChain) {
  if (!chain?.currentLink || !state.you) return [];
  return state.you.hand.filter((card) => {
    const rule = getReactionRule(card);
    if (!rule ||
      (card.attackReaction && chain.attacker !== 'you') ||
      (card.defenseReaction && chain.attacker !== 'npc')) return false;
    if (rule.requiresAttackCost && (chain.currentLink.attack.cost || 0) < rule.requiresAttackCost) return false;
    const cost = Number.isInteger(card.cost) ? card.cost : 0;
    const missing = Math.max(0, cost - state.resources);
    return missing === 0 || Boolean(choosePitchCards(state.you.hand.filter((candidate) => candidate !== card), missing));
  });
}

function setNpcTutorialNote(message) {
  state.tutorialNpcNote = message;
}

function tutorialPhaseCopy() {
  const chain = state.combatChain;
  const link = chain?.currentLink;
  if (state.phase === 'action') {
    if (state.actionPoints < 1) {
      return {
        title: 'Turn Complete',
        copy: 'You have no Action Points remaining. Your attack has resolved and your action is complete.',
        hint: 'Choose End Turn to let the NPC take its turn. If an open chain remains, ending your turn closes it automatically.',
      };
    }
    return {
      title: 'Action Phase',
      copy: `You have ${state.actionPoints} Action Point${state.actionPoints === 1 ? '' : 's'}. Drag a highlighted Attack Action from your hand to the Combat Chain. If it costs more than your current resources, the game will ask you to pitch.`,
      hint: 'Use a card’s pitch value to pay a cost: first play the card, then drag the chosen pitch card from your hand into the highlighted Pitch zone.',
    };
  }
  if (state.phase === 'reaction-payment') {
    const pending = state.pendingReaction;
    const missing = Math.max(0, (pending?.cost || 0) - state.resources);
    return {
      title: 'Paying for a Reaction',
      copy: `${pending?.card?.name || pending?.name || 'The selected card'} needs ${missing} more resource. Drag one or more highlighted cards from your hand into the Pitch zone; their pitch values are added to your resources.`,
      hint: 'You may pitch more than one card. Once its cost is paid, the reaction is added to the stack and priority passes to the NPC.',
    };
  }
  if (state.phase === 'payment') {
    const pending = state.pendingPlay;
    const missing = Math.max(0, (pending?.cost || 0) - state.resources);
    return {
      title: 'Paying a Cost',
      copy: `${pending?.name || 'The selected card'} needs ${missing} more resource. Drag one or more highlighted cards from your hand into the Pitch zone; their pitch values are added to your resources.`,
      hint: 'You may pitch more than one card. Once you have enough resources, the pending card is played automatically; any excess resources remain available this turn.',
    };
  }
  if (state.phase === 'defend' && link) {
    const available = [
      ...state.you.hand.filter((card) => (card.defense || 0) > 0),
      ...state.you.equipment.filter((card) =>
        (card.defense || 0) > 0 && !state.usedEquipment.has(card.cardId)),
    ].sort((a, b) => (b.defense || 0) - (a.defense || 0));
    const blocks = [];
    let defense = 0;
    for (const card of available) {
      if (defense >= link.attackPower) break;
      blocks.push(card);
      defense += card.defense || 0;
    }
    return {
      title: 'Defend Step',
      copy: `The NPC attacks for ${link.attackPower} power. Drag cards from your hand and/or unused equipment to the Combat Chain to block; their defense values add together.`,
      hint: blocks.length
        ? `Suggested block: ${blocks.map((card) => `${card.name} (${card.defense})`).join(' + ')} = ${defense} defense${defense >= link.attackPower ? ', enough to stop this attack.' : `; the remaining ${link.attackPower - defense} will still hit.`} You can block less to keep cards for later.`
        : 'No available card or unused equipment has defense. You can take the damage, then finish defending to continue.',
    };
  }
  if (state.phase === 'reaction' && chain?.priority === 'you' && link) {
    const reactions = getLegalHumanReactions(chain);
    const stackHint = chain.reactions.length
      ? 'If both players pass while reactions are waiting, the most recent reaction resolves first and priority returns. Pass with an empty stack to proceed to damage.'
      : 'After a reaction is played, priority passes to the NPC. Both players must pass with an empty stack before damage is calculated.';
    return {
      title: 'Reaction Step',
      copy: `You have priority on link ${chain.links.length}. Drag a highlighted legal ${chain.attacker === 'you' ? 'Attack' : 'Defense'} Reaction onto the Combat Chain, or choose Pass priority.`,
      hint: reactions.length
        ? `Legal reactions: ${reactions.map((card) => card.name).join(', ')}. Their costs must be payable from your resources and remaining hand. ${stackHint}`
        : `No supported reaction in your hand is legal and payable for this link. Choose Pass priority. ${stackHint}`,
    };
  }
  if (state.phase === 'damage' && link) {
    const defense = link.defenders.reduce((sum, entry) => sum + (entry.card.defense || 0), 0);
    return {
      title: 'Damage Step',
      copy: `Damage is calculated after reactions: ${link.attackPower} attack power minus ${defense} defense, with a minimum of zero. Any remaining damage reduces life.`,
      hint: 'This link resolves before the next link or the end of the combat chain.',
    };
  }
  if (state.phase === 'resolution' && chain?.resolvedLink) {
    return {
      title: 'Resolution Step',
      copy: chain.resolvedLink.goAgain
        ? 'This attack has Go Again, so resolving it grants an Action Point. You can use that point to continue your turn and start another chain link.'
        : 'The attack has resolved. Without Go Again, the combat chain closes and your action ends.',
      hint: 'Go Again is shown in the chain summary. The game applies its Action Point when this link finishes resolving.',
    };
  }
  return {
    title: 'Silver Age Tutorial',
    copy: 'Follow the highlighted cards and board zones for guidance on the current step.',
    hint: 'You can reopen these tips at any time with the Tutorial tips button.',
  };
}

function updateTutorialCoach() {
  const guideButton = $('#open-phase-guide');
  const note = $('#tutorial-note');
  $('#turn-panel').classList.toggle('tutorial-mode', Boolean(state.tutorialMode && state.stage && state.you));
  if (!state.tutorialMode || !state.stage || !state.you) {
    guideButton.hidden = true;
    note.hidden = true;
    $('#card-value-zoom').hidden = true;
    state.stage?.setTutorialHints();
    return;
  }

  guideButton.hidden = false;
  const npcExplanationIsRelevant = ['action', 'attack', 'defend', 'reaction', 'reaction-payment', 'damage', 'resolution', 'end']
    .includes(state.phase);
  if (state.tutorialNpcNote && npcExplanationIsRelevant) {
    const currentAction = $('#turn-status').textContent.trim();
    const explanation = state.tutorialNpcNote || 'The NPC is considering its legal actions for this step.';
    note.textContent = `${explanation} ${currentAction}`;
    note.hidden = false;
  } else {
    note.hidden = true;
  }

  const { title, copy, hint } = tutorialPhaseCopy();
  $('#phase-guide-title').textContent = title;
  $('#phase-guide-copy').textContent = copy;
  $('#phase-guide-hint').textContent = hint;

  const playable = state.phase === 'action' && state.currentPlayer === 'you' && state.actionPoints > 0 &&
    state.combatChain?.attacker !== 'npc'
    ? state.you.hand.filter((card) => card.attackAction && Number.isInteger(card.cost) &&
      (card.cost <= state.resources ||
        choosePitchCards(state.you.hand.filter((candidate) => candidate !== card), card.cost - state.resources)))
    : [];
  let highlighted = playable;
  let zone = playable.length ? 'combat' : null;

  if (state.phase === 'payment' || state.phase === 'reaction-payment') {
    const pending = state.pendingPlay || state.pendingReaction;
    const needed = Math.max(0, (pending?.cost || 0) - state.resources);
    highlighted = choosePitchCards(state.you.hand, needed) ||
      state.you.hand.filter((card) => (card.pitch || 0) > 0);
    zone = highlighted.length ? 'pitch' : null;
  } else if (state.phase === 'defend') {
    const link = state.combatChain?.currentLink;
    const defenders = [
      ...state.you.hand.filter((card) => (card.defense || 0) > 0),
      ...state.you.equipment.filter((card) =>
        (card.defense || 0) > 0 && !state.usedEquipment.has(card.cardId)),
    ].sort((a, b) => (b.defense || 0) - (a.defense || 0));
    highlighted = [];
    let total = 0;
    for (const card of defenders) {
      if (total >= (link?.attackPower || Infinity)) break;
      highlighted.push(card);
      total += card.defense || 0;
    }
    zone = highlighted.length ? 'combat' : null;
  } else if (state.phase === 'reaction' && state.combatChain?.priority === 'you') {
    highlighted = getLegalHumanReactions();
    zone = highlighted.length ? 'combat' : null;
  } else if (state.phase !== 'action') {
    highlighted = [];
  }

  const arrowCard = highlighted[0];
  state.stage.setTutorialHints({
    cardIds: highlighted.map((card) => card.cardId),
    zone,
    arrowCardId: arrowCard?.cardId,
  });
  const showCardValues = ['action', 'payment', 'reaction-payment', 'defend', 'reaction'].includes(state.phase);
  const exampleCard = state.pendingPlay ||
    state.pendingReaction?.card ||
    arrowCard ||
    state.combatChain?.currentLink?.attack ||
    state.you.hand[0] ||
    state.you.equipment.find((card) => card.image);
  $('#card-value-zoom').hidden = !showCardValues;
  for (const [imageId, valueId, value, corner] of [
    ['pitch-value-card-image', 'pitch-value-number', exampleCard?.pitch, 'top-left'],
    ['cost-value-card-image', 'cost-value-number', exampleCard?.cost, 'top-right'],
    ['block-value-card-image', 'block-value-number', exampleCard?.defense, 'bottom-left'],
    ['attack-value-card-image', 'attack-value-number', exampleCard?.power, 'bottom-right'],
  ]) {
    const image = $(`#${imageId}`);
    image.alt = exampleCard?.image ? `${exampleCard.name}, magnified ${corner} corner` : '';
    image.hidden = !exampleCard?.image;
    if (exampleCard?.image) {
      image.onerror = () => { image.hidden = true; };
      if (image.src !== exampleCard.image) image.src = exampleCard.image;
    }
    $(`#${valueId}`).textContent = Number.isFinite(value) ? String(value) : '—';
  }

  const guideKey = [
    state.turnNumber,
    state.currentPlayer,
    state.phase,
    state.combatChain?.links.length || 0,
    state.combatChain?.priority || '',
    state.pendingPlay?.cardId || state.pendingReaction?.card?.cardId || '',
  ].join(':');
  const playerChoicePhase = state.currentPlayer === 'you' &&
    ['action', 'payment', 'reaction-payment'].includes(state.phase);
  const playerDefenseChoice = state.phase === 'defend' && state.combatChain?.attacker === 'npc';
  const playerReactionPriority = state.phase === 'reaction' && state.combatChain?.priority === 'you';
  if ((playerChoicePhase || playerDefenseChoice || playerReactionPriority) && guideKey !== state.tutorialGuideKey) {
    state.tutorialGuideKey = guideKey;
    const guide = $('#phase-guide');
    guide.scrollTop = 0;
    if (!guide.open) {
      guide.showModal();
      $('#phase-guide-title').focus({ preventScroll: true });
      guide.scrollTop = 0;
    }
  } else if (!$('#phase-guide').open) {
    state.tutorialGuideKey = guideKey;
  }
}

function openCombatChain(attacker) {
  if (!state.combatChain) state.combatChain = createCombatChain(attacker);
  return state.combatChain;
}

function createCombatLink(attacker, attack) {
  const chain = openCombatChain(attacker);
  const link = makeCombatLink(attack);
  if (/\bLightning\b/i.test(attack.type || '')) {
    if (attacker === 'you') state.lightningPlayedThisTurn = true;
    else state.npcLightningPlayedThisTurn = true;
  }
  chain.links.push(link);
  chain.currentLink = link;
  state.actionPoints--;
  state.phase = 'attack';
  state.stage.setTurnActive(false);
  state.stage.setDefenseActive(false);
  state.stage.setReactionActive(false);
  if (attack.isWeaponAttack) {
    const board = attacker === 'you' ? state.humanBoard : state.opponentBoard;
    board.playWeaponAttack(attack.weapon);
  }
  updatePlayerHud();
  return link;
}

function activateWeapon() {
  const weapon = state.you?.equipment.find((item) => item.cardId === $('#weapon-choice').value);
  if (!weapon || state.phase !== 'action' || state.currentPlayer !== 'you' ||
    state.actionPoints < 1 || state.combatChain?.attacker === 'npc') return;
  const attack = evaluateWeaponAttack({ ...weapon, rules: weapon.ability }, {
    usedThisTurn: state.usedWeapons.has(weapon.cardId),
    pitchedCosts: state.pitchedCostsThisTurn,
    discardedCost: state.discardedCostThisTurn,
    lightningPlayed: state.lightningPlayedThisTurn,
    draconicLinks: state.combatChain?.links.filter((link) =>
      /\bDraconic\b/i.test(link.attack.type || '')).length || 0,
    lightningAttack: state.combatChain?.links.some((link) =>
      /\bLightning\b/i.test(link.attack.type || '')) || false,
  });
  if (!attack) {
    $('#turn-status').textContent = `${weapon.name} cannot be activated with the current game state.`;
    return;
  }
  Object.assign(attack, { name: weapon.name, type: weapon.type, attackAction: true, isWeaponAttack: true });
  const missing = Math.max(0, attack.cost - state.resources);
  if (missing > 0) {
    if (!choosePitchCards(state.you.hand, missing)) {
      $('#turn-status').textContent = `Not enough pitch value to activate ${weapon.name}.`;
      return;
    }
    state.pendingPlay = attack;
    state.phase = 'payment';
    $('#end-turn').disabled = true;
    $('#turn-status').textContent = `Pitch to pay ${missing} resource for ${weapon.name}.`;
    updatePlayerHud();
    return;
  }
  state.resources -= attack.cost;
  state.usedWeapons.add(weapon.cardId);
  $('#end-turn').disabled = true;
  $('#turn-status').textContent = `${weapon.name} attacks for ${attack.power}.`;
  createCombatLink('you', attack);
  state.turnTimer = setTimeout(startCombat, 300);
}

function playHumanReaction(card) {
  const chain = state.combatChain;
  const link = chain?.currentLink;
  const rule = getReactionRule(card);
  if (!link || state.phase !== 'reaction' || chain.priority !== 'you') {
    return rejectCardDrop('You do not have priority to play a reaction.');
  }
  if (!rule) return rejectCardDrop(`${card.name} has no supported reaction effect.`);
  if (card.attackReaction && chain.attacker !== 'you') {
    return rejectCardDrop('Only the attacking player can play an Attack Reaction.');
  }
  if (card.defenseReaction && chain.attacker !== 'npc') {
    return rejectCardDrop('Only the defending player can play a Defense Reaction.');
  }
  if (!state.you.hand.includes(card)) return rejectCardDrop('That reaction is no longer in your hand.');
  if (rule.requiresAttackCost && (link.attack.cost || 0) < rule.requiresAttackCost) {
    return rejectCardDrop(`${card.name} requires an attack with cost ${rule.requiresAttackCost} or more.`);
  }

  const cost = Number.isInteger(card.cost) ? card.cost : 0;
  const missing = Math.max(0, cost - state.resources);
  if (missing > 0 && !choosePitchCards(state.you.hand.filter((handCard) => handCard !== card), missing)) {
    return rejectCardDrop(`Not enough pitch value to pay ${card.name}'s cost of ${cost}.`);
  }
  state.you.hand.splice(state.you.hand.indexOf(card), 1);
  if (missing > 0) {
    state.pendingReaction = { card, rule, cost };
    state.phase = 'reaction-payment';
    $('#turn-status').textContent = `Pitch to pay ${missing} resource for ${card.name}.`;
    updatePlayerHud();
    return { accepted: true, pendingReaction: true };
  }
  state.resources -= cost;
  addReactionToStack('you', card, rule);
  updatePlayerHud();
  return { accepted: true, afterPlacement: resumeReactionPriority };
}

function addReactionToStack(playerName, card, rule) {
  const chain = state.combatChain;
  const item = { player: playerName, card, rule };
  chain.reactions.push(item);
  chain.currentLink.reactions.push(item);
  chain.priority = playerName === 'you' ? 'npc' : 'you';
  chain.consecutivePasses = 0;
  state.phase = 'reaction';
  $('#turn-status').textContent = `${playerName === 'you' ? 'You' : 'NPC'} put ${card.name} on the reaction stack.`;
}

function handleCardDrop(zone, card) {
  if (zone === 'defend') {
    if (state.phase !== 'defend' || state.combatChain?.attacker !== 'npc' || !state.combatChain.currentLink) {
      return rejectCardDrop('There is no attack to defend right now.');
    }
    if ((card.defense || 0) < 1) return rejectCardDrop(`${card.name} has no defense value.`);
    if (card.isEquipment) {
      if (state.usedEquipment.has(card.cardId)) return rejectCardDrop(`${card.name} has already defended this combat chain.`);
      state.usedEquipment.add(card.cardId);
    } else {
      const handIndex = state.you.hand.indexOf(card);
      if (handIndex < 0) return rejectCardDrop('That card is no longer in your hand.');
      state.you.hand.splice(handIndex, 1);
    }
    state.combatChain.currentLink.defenders.push({ player: 'you', card });
    $('#turn-status').textContent = `${card.name} defends for ${card.defense}.`;
    updatePlayerHud();
    return { accepted: true };
  }

  if (zone === 'reaction') return playHumanReaction(card);

  if (state.currentPlayer !== 'you') return rejectCardDrop('It is not your turn.');
  const handIndex = state.you.hand.indexOf(card);
  if (handIndex < 0) return rejectCardDrop('That card is no longer in your hand.');

  if (zone === 'pitch') {
    if (!['payment', 'reaction-payment'].includes(state.phase) || (!state.pendingPlay && !state.pendingReaction)) {
      return rejectCardDrop('You may pitch only while paying for a card or reaction.');
    }
    if (!card.pitch) return rejectCardDrop(`${card.name} has no pitch value.`);

    state.you.hand.splice(handIndex, 1);
    state.you.pitchZone.push(card);
    state.resources += card.pitch;
    state.pitchedCostsThisTurn.push(card.cost || 0);
    if (state.pendingReaction) {
      const pending = state.pendingReaction;
      if (state.resources >= pending.cost) {
        state.resources -= pending.cost;
        state.pendingReaction = null;
        addReactionToStack('you', pending.card, pending.rule);
        updatePlayerHud();
        return {
          accepted: true,
          completePendingReaction: true,
          afterPlacement: resumeReactionPriority,
        };
      }
      $('#turn-status').textContent = `${card.name} pitched for ${card.pitch}. ${pending.cost - state.resources} more resource needed.`;
      updatePlayerHud();
      return { accepted: true };
    }
    const paid = state.resources >= state.pendingPlay.cost;
    if (paid) {
      state.resources -= state.pendingPlay.cost;
      const attack = state.pendingPlay;
      state.pendingPlay = null;
      if (attack.isWeaponAttack) state.usedWeapons.add(attack.weapon.cardId);
      createCombatLink('you', attack);
      $('#turn-status').textContent = `Paid the cost. ${card.name} pitched for ${card.pitch}; ${attack.name} attacks.`;
    } else {
      $('#turn-status').textContent = `${card.name} pitched for ${card.pitch}. ${state.pendingPlay.cost - state.resources} more resource needed.`;
    }
    updatePlayerHud();
    return {
      accepted: true,
      completePendingPlay: paid,
      afterPlacement: paid ? startCombat : undefined,
    };
  }

  if (state.phase !== 'action' || state.combatChain?.attacker === 'npc') {
    return rejectCardDrop('It is not your action phase.');
  }
  if (zone !== 'combat') return rejectCardDrop('Drop an Attack Action on the combat chain.');
  if (state.pendingPlay || state.pendingReaction) return rejectCardDrop('Finish paying for the pending card first.');
  if (state.actionPoints < 1) return rejectCardDrop('You have no Action Points remaining.');
  if (!card.attackAction) return rejectCardDrop('Only Attack Action cards can be played to the combat chain right now.');
  if (!Number.isInteger(card.cost)) return rejectCardDrop(`${card.name} has a variable or unavailable cost and cannot be played yet.`);
  if (state.combatChain && state.combatChain.attacker !== 'you') {
    return rejectCardDrop('You cannot add an attack to the NPC combat chain.');
  }

  const remainingCost = Math.max(0, card.cost - state.resources);
  if (remainingCost > 0) {
    const pitchPlan = choosePitchCards(state.you.hand.filter((handCard) => handCard !== card), remainingCost);
    if (!pitchPlan) return rejectCardDrop(`Not enough pitch value in hand to pay ${card.name}'s cost of ${card.cost}.`);
    state.you.hand.splice(handIndex, 1);
    state.pendingPlay = card;
    state.phase = 'payment';
    $('#end-turn').disabled = true;
    $('#turn-status').textContent = `Pay ${remainingCost} resource for ${card.name} by pitching from hand.`;
    updatePlayerHud();
    return { accepted: true, pendingPlay: true };
  }

  state.resources -= card.cost;
  state.you.hand.splice(handIndex, 1);
  createCombatLink('you', card);
  $('#end-turn').disabled = true;
  $('#turn-status').textContent = `${card.name} attacks.`;
  updatePlayerHud();
  state.stage.setTurnActive(false);
  return { accepted: true, afterPlacement: startCombat };
}

function cyclePitch(player) {
  player.library.push(...player.pitchZone);
  player.pitchZone = [];
  const board = player === state.you ? state.humanBoard : state.opponentBoard;
  board.cyclePitch();
}

function drawUp(player) {
  const drawn = draw(player, Math.max(0, player.hero.intellect - player.hand.length));
  const board = player === state.you ? state.humanBoard : state.opponentBoard;
  board.addCards(drawn);
}

function beginHumanTurn() {
  setNpcTutorialNote('');
  state.currentPlayer = 'you';
  state.phase = 'action';
  state.turnNumber++;
  state.actionPoints = 1;
  state.resources = 0;
  state.pitchedCostsThisTurn = [];
  state.discardedCostThisTurn = 0;
  state.lightningPlayedThisTurn = false;
  state.usedWeapons.clear();
  state.combatChain = null;
  state.usedEquipment.clear();
  $('#end-turn').disabled = false;
  state.stage.setDefenseActive(false);
  state.stage.setReactionActive(false);
  state.stage.setTurnActive(true);
  $('#turn-status').textContent = `Your turn ${state.turnNumber}: 1 Action Point. Play an Attack Action.`;
  updatePlayerHud();
}

function beginNpcTurn(isFirstGameTurn = false) {
  state.npcTurnIsFirst = isFirstGameTurn;
  state.currentPlayer = 'npc';
  state.phase = 'action';
  state.actionPoints = 1;
  state.npcResources = 0;
  state.npcPitchedCostsThisTurn = [];
  state.npcDiscardedCostThisTurn = 0;
  state.npcLightningPlayedThisTurn = false;
  state.usedWeapons.clear();
  state.combatChain = null;
  state.usedEquipment.clear();
  state.stage.setTurnActive(false);
  state.stage.setDefenseActive(false);
  state.stage.setReactionActive(false);
  $('#end-turn').disabled = true;
  $('#turn-status').textContent = 'NPC Action Phase.';
  updatePlayerHud();
  clearTimeout(state.turnTimer);
  runNpcAction(isFirstGameTurn);
}

function endHumanTurn() {
  if (!state.stage || !state.you || !state.turnNumber || state.currentPlayer !== 'you' ||
    state.phase !== 'action' || $('#end-turn').disabled) return;
  if (state.pendingPlay || state.pendingReaction) {
    $('#turn-status').textContent = 'Finish paying for the pending card before ending your turn.';
    return;
  }
  if (state.combatChain) closeCombatChain();
  $('#end-turn').disabled = true;
  state.stage.setTurnActive(false);
  state.stage.setReactionActive(false);
  cyclePitch(state.you);
  state.resources = 0;
  state.actionPoints = 0;
  drawUp(state.you);
  if (state.firstGameTurn) drawUp(state.npc);
  state.firstGameTurn = false;
  $('#turn-status').textContent = 'End Phase complete.';
  updatePlayerHud();
  beginNpcTurn();
}

function runNpcAction(isFirstGameTurn) {
  const choice = chooseNpcAttack(state.npc, state.you, state.npcResources);
  if (!choice) {
    const weaponChoice = chooseNpcWeaponAttack(state.npc, state.npcResources, {
      usedWeapons: state.usedWeapons,
      pitchedCosts: state.npcPitchedCostsThisTurn,
      discardedCost: state.npcDiscardedCostThisTurn,
      lightningPlayed: state.npcLightningPlayedThisTurn,
      draconicLinks: state.combatChain?.links.filter((link) =>
        /\bDraconic\b/i.test(link.attack.type || '')).length || 0,
      lightningAttack: state.combatChain?.links.some((link) =>
        /\bLightning\b/i.test(link.attack.type || '')) || false,
    });
    if (weaponChoice) {
      const pitchedCards = weaponChoice.pitchPlan;
      for (const card of weaponChoice.pitchPlan) {
        const index = state.npc.hand.indexOf(card);
        if (index < 0) continue;
        state.npc.hand.splice(index, 1);
        state.npc.pitchZone.push(card);
        state.npcResources += card.pitch || 0;
        state.npcPitchedCostsThisTurn.push(card.cost || 0);
        state.opponentBoard.pitchCard(card);
      }
      state.npcResources -= weaponChoice.attack.cost;
      state.usedWeapons.add(weaponChoice.weapon.cardId);
      const attack = {
        ...weaponChoice.attack,
        name: weaponChoice.weapon.name,
        type: weaponChoice.weapon.type,
        attackAction: true,
        isWeaponAttack: true,
      };
      createCombatLink('npc', attack);
      setNpcTutorialNote(
        `The NPC chose a weapon attack${pitchedCards.length
          ? ` after pitching ${pitchedCards.map((card) => `${card.name} (${card.pitch})`).join(', ')}`
          : ''} to pay its cost.`,
      );
      $('#turn-status').textContent =
        `NPC attacks with ${weaponChoice.weapon.name} (${attack.power} Power).`;
      updatePlayerHud();
      state.turnTimer = setTimeout(startCombat, 400);
      return;
    }
    if (state.combatChain) {
      setNpcTutorialNote('The NPC found no payable follow-up attack, so it closes its chain.');
      $('#turn-status').textContent = 'NPC has no payable follow-up attack and closes the combat chain.';
      closeCombatChain();
    } else {
      setNpcTutorialNote('The NPC found no legal, payable Attack Action and passes its action.');
      $('#turn-status').textContent = 'NPC has no payable Attack Action and passes.';
      updatePlayerHud();
      state.turnTimer = setTimeout(() => finishNpcTurn(isFirstGameTurn), 900);
    }
    return;
  }

  const pitchedCards = choice.pitchPlan;
  for (const card of choice.pitchPlan) {
    const index = state.npc.hand.indexOf(card);
    if (index < 0) continue;
    state.npc.hand.splice(index, 1);
    state.npc.pitchZone.push(card);
    state.npcResources += card.pitch || 0;
    state.npcPitchedCostsThisTurn.push(card.cost || 0);
    state.opponentBoard.pitchCard(card);
  }
  state.npcResources -= choice.card.cost;
  state.npc.hand.splice(state.npc.hand.indexOf(choice.card), 1);
  createCombatLink('npc', choice.card);
  state.opponentBoard.playAttack(choice.card);
  setNpcTutorialNote(
    `The NPC selected ${choice.card.name}${pitchedCards.length
      ? ` and pitched ${pitchedCards.map((card) => `${card.name} (${card.pitch})`).join(', ')} to pay for it`
      : ' and paid with its available resources'}.`,
  );
  $('#turn-status').textContent = `NPC attacks with ${choice.card.name} (${choice.card.power} Power).`;
  updatePlayerHud();
  state.turnTimer = setTimeout(startCombat, 400);
}

function startCombat() {
  const chain = state.combatChain;
  const link = chain?.currentLink;
  if (!chain || !link) return;
  state.phase = 'attack';
  const attackPower = link.attackPower;
  $('#turn-status').textContent = `Attack Step: ${link.attack.name}, ${attackPower} Power${link.goAgain ? ' (Go Again)' : ''}.`;
  updatePlayerHud();

  if (chain.attacker === 'npc') {
    state.phase = 'defend';
    state.stage.setDefenseActive(true);
    $('#end-turn').disabled = true;
    $('#turn-status').textContent = `Defend Step, link ${chain.links.length}: ${link.attack.name} attacks for ${attackPower}. Add any number of hand or equipment defenders, then finish defending.`;
    updatePlayerHud();
    return;
  }

  const availableEquipment = state.npc.equipment.filter((card) => !state.usedEquipment.has(card.cardId));
  const defenders = chooseNpcDefenders({ ...state.npc, equipment: availableEquipment }, attackPower);
  for (const card of defenders) {
    if (!card.isEquipment) {
      const index = state.npc.hand.indexOf(card);
      if (index >= 0) state.npc.hand.splice(index, 1);
    } else {
      state.usedEquipment.add(card.cardId);
    }
    link.defenders.push({ player: 'npc', card });
    state.opponentBoard.addDefender(card);
  }
  setNpcTutorialNote(defenders.length
    ? `The NPC blocks with ${defenders.map((card) => `${card.name} (${card.defense} defense)`).join(', ')} to reduce your attack's damage.`
    : 'The NPC chose not to block, preserving its cards and equipment; your attack should deal its full power.');
  $('#turn-status').textContent = defenders.length
    ? `NPC blocks with ${defenders.map((card) => card.name).join(', ')}.`
    : 'NPC takes the attack without blocking.';
  updatePlayerHud();
  enterReactionStep();
}

function confirmHumanDefense() {
  if (state.phase !== 'defend' || state.combatChain?.attacker !== 'npc') return;
  state.stage.setDefenseActive(false);
  enterReactionStep();
}

function enterReactionStep() {
  const chain = state.combatChain;
  if (!chain?.currentLink) return;
  state.phase = 'reaction';
  chain.priority = chain.attacker;
  chain.consecutivePasses = 0;
  $('#turn-status').textContent = `Reaction Step, link ${chain.links.length}. ${chain.priority === 'you' ? 'Your' : "NPC's"} priority. Drag a supported reaction onto the chain or pass priority.`;
  state.stage.setDefenseActive(false);
  state.stage.setReactionActive(chain.priority === 'you');
  updatePlayerHud();
  resumeReactionPriority();
}

function resumeReactionPriority() {
  const chain = state.combatChain;
  if (!chain || state.phase !== 'reaction') return;
  state.stage.setReactionActive(chain.priority === 'you');
  updatePlayerHud();
  if (chain.priority === 'npc') state.turnTimer = setTimeout(runNpcReactionPriority, 450);
}

function runNpcReactionPriority() {
  const chain = state.combatChain;
  const link = chain?.currentLink;
  if (!chain || !link || state.phase !== 'reaction' || chain.priority !== 'npc') return;
  const kind = chain.attacker === 'npc' ? 'attack' : 'defense';
  const opponent = chain.attacker === 'npc' ? state.you : state.npc;
  const defense = link.defenders.reduce((sum, entry) => sum + (entry.card.defense || 0), 0);
  const choice = chooseNpcReaction(state.npc, kind, link.attack.cost, link.attackPower, defense, opponent.life, state.npcResources);
  if (!choice) {
    setNpcTutorialNote('The NPC has no supported reaction it can legally play, so it passes priority.');
    passPriority('npc');
    return;
  }
  for (const card of choice.pitchPlan) {
    const index = state.npc.hand.indexOf(card);
    if (index < 0) continue;
    state.npc.hand.splice(index, 1);
    state.npc.pitchZone.push(card);
    state.npcResources += card.pitch || 0;
    state.opponentBoard.pitchCard(card);
  }
  state.npcResources -= choice.card.cost || 0;
  state.npc.hand.splice(state.npc.hand.indexOf(choice.card), 1);
  const rule = getReactionRule(choice.card);
  addReactionToStack('npc', choice.card, rule);
  state.opponentBoard.playReaction(choice.card, Boolean(rule.defense));
  setNpcTutorialNote(`The NPC plays ${choice.card.name} as a ${rule.defense ? 'Defense' : 'Attack'} Reaction. Its effect will apply when the reaction stack resolves.`);
  $('#turn-status').textContent = `NPC puts ${choice.card.name} on the reaction stack.`;
  updatePlayerHud();
  resumeReactionPriority();
}

function passPriority(playerName) {
  const chain = state.combatChain;
  if (!chain || state.phase !== 'reaction' || chain.priority !== playerName) return;
  const next = passCombatPriority(chain, playerName);
  if (next === 'resolve-stack') {
    const item = chain.reactions.pop();
    applyReactionEffect(chain.currentLink, { ...item.rule, player: item.player, card: item.card });
    $('#turn-status').textContent = `Resolved ${item.card.name}. ${chain.priority === 'you' ? 'Your' : "NPC's"} priority resumes.`;
    updatePlayerHud();
    resumeReactionPriority();
    return;
  }
  if (next === 'damage') {
    resolveDamageStep();
    return;
  }
  $('#turn-status').textContent = `${playerName === 'you' ? 'You' : 'NPC'} passes priority.`;
  updatePlayerHud();
  resumeReactionPriority();
}

function resolveDamageStep() {
  const chain = state.combatChain;
  const link = chain?.currentLink;
  if (!chain || !link) return;
  state.phase = 'damage';
  const attackPower = link.attackPower;
  const { defense: totalDefense, damage } = calculateCombatDamage(link);
  const defender = chain.attacker === 'you' ? state.npc : state.you;
  defender.life -= damage;
  link.hit = damage > 0;
  let onHitMessage = '';
  if (link.hit && link.onHitDiscard && defender.hand.length) {
    const discarded = defender.hand.splice(Math.floor(Math.random() * defender.hand.length), 1)[0];
    defender.graveyard.push(discarded);
    const board = defender === state.you ? state.humanBoard : state.opponentBoard;
    board.discardCard(discarded);
    onHitMessage = ` ${link.attack.name} hits; ${defender.hero.name} discards ${discarded.name}.`;
  }
  state.stage.setReactionActive(false);
  $('#turn-status').textContent =
    `Damage Step (after reactions): ${attackPower} Power - ${totalDefense} Defense = ${damage} damage${damage > 0 ? ' (hit)' : ''}.${onHitMessage}`;
  updatePlayerHud();
  if (defender.life <= 0) {
    state.phase = 'game-over';
    state.currentPlayer = null;
    $('#end-turn').disabled = true;
    $('#confirm-defense').hidden = true;
    $('#turn-status').textContent = `${chain.attacker === 'you' ? 'You' : 'NPC'} win. Damage Step reduced ${defender.hero.name}'s life to ${defender.life}.`;
    updatePlayerHud();
    return;
  }
  state.turnTimer = setTimeout(resolveCombatLink, 1000);
}

function resolveCombatLink() {
  const chain = state.combatChain;
  const link = chain?.currentLink;
  if (!chain || !link) return;
  state.phase = 'resolution';
  state.actionPoints = grantGoAgain(link, state.actionPoints);
  const linkNumber = chain.links.length;
  chain.resolvedLink = link;
  chain.currentLink = null;
  state.stage.setReactionActive(false);
  $('#turn-status').textContent = `Resolution Step: link ${linkNumber} resolved${link.goAgain ? ' with Go Again (+1 Action Point)' : ''}.`;
  if (state.actionPoints > 0 && chain.attacker === 'you') {
    state.phase = 'action';
    $('#end-turn').disabled = false;
    state.stage.setTurnActive(true);
    updatePlayerHud();
    return;
  }
  if (state.actionPoints > 0 && chain.attacker === 'npc') {
    state.phase = 'action';
    updatePlayerHud();
    state.turnTimer = setTimeout(() => runNpcAction(state.npcTurnIsFirst), 500);
    return;
  }
  closeCombatChain();
}

function closeCombatChain() {
  const chain = state.combatChain;
  if (!chain) return;
  state.phase = 'close';
  const attacker = chain.attacker === 'you' ? state.you : state.npc;
  for (const link of chain.links) {
    if (!link.attack.isWeaponAttack) attacker.graveyard.push(link.attack);
    for (const entry of link.defenders) {
      if (!entry.card.isEquipment) {
        const player = entry.player === 'you' ? state.you : state.npc;
        player.graveyard.push(entry.card);
      }
    }
    for (const reaction of link.reactions) {
      if (reaction.rule.defense) continue;
      const player = reaction.player === 'you' ? state.you : state.npc;
      player.graveyard.push(reaction.card);
    }
  }
  state.combatChain = null;
  state.usedEquipment.clear();
  state.humanBoard.closeCombatChain();
  state.stage.setDefenseActive(false);
  state.stage.setReactionActive(false);

  if (chain.attacker === 'npc') {
    finishNpcTurn(state.npcTurnIsFirst);
    return;
  }
  state.currentPlayer = 'you';
  state.phase = 'action';
  $('#end-turn').disabled = false;
  state.stage.setTurnActive(state.actionPoints > 0);
  $('#turn-status').textContent = `Combat chain closed. ${state.actionPoints} Action Points remain.`;
  updatePlayerHud();
}

function finishNpcTurn(isFirstGameTurn) {
  if (state.phase === 'game-over') return;
  state.phase = 'end';
  cyclePitch(state.npc);
  state.npcResources = 0;
  state.actionPoints = 0;
  if (isFirstGameTurn && state.firstGameTurn) drawUp(state.you);
  drawUp(state.npc);
  state.firstGameTurn = false;
  state.npcTurnIsFirst = false;
  $('#turn-status').textContent = 'NPC End Phase complete.';
  setNpcTutorialNote('The NPC finished its turn, cycles its pitched cards back into its deck, and draws back up.');
  updatePlayerHud();
  state.turnTimer = setTimeout(beginHumanTurn, 700);
}

$('#start').onclick = startGame;
$('#end-turn').onclick = endHumanTurn;
$('#confirm-defense').onclick = confirmHumanDefense;
$('#pass-priority').onclick = () => passPriority('you');
$('#close-chain').onclick = closeCombatChain;
$('#activate-weapon').onclick = activateWeapon;
$('#toggle-go-again').onclick = () => {
  const link = state.combatChain?.currentLink;
  if (!link || state.currentPlayer !== 'you') return;
  link.goAgain = !link.goAgain;
  $('#turn-status').textContent = `${link.attack.name}: Go Again ${link.goAgain ? 'enabled' : 'disabled'} for this link.`;
  updatePlayerHud();
};
$('#select-magic').onclick = () => showMenuScreen('magic-coming-soon');
$('#select-fab').onclick = () => showMenuScreen('main-menu');
$('#magic-back').onclick = () => showMenuScreen('game-selection');
$('#change-game').onclick = () => showMenuScreen('game-selection');
$('#open-modes').onclick = () => showMenuScreen('mode-menu');
$('#mode-back').onclick = () => showMenuScreen('main-menu');
function selectSilverAgeMode(tutorialMode) {
  state.tutorialMode = tutorialMode;
  state.tutorialGuideKey = '';
  state.tutorialNpcNote = '';
  state.you = null;
  state.npc = null;
  $('#picker-you').hidden = false;
  $('#picker-npc').hidden = true;
  $('#selection-summary').hidden = true;
  $('#start').disabled = true;
  showMenuScreen('hero-selection');
  renderList('you');
}
$('#mode-silver-age').onclick = () => selectSilverAgeMode(false);
$('#mode-silver-age-tutorial').onclick = () => selectSilverAgeMode(true);
$('#hero-back').onclick = () => {
  state.you = null;
  state.npc = null;
  showMenuScreen('mode-menu');
};
$('#open-tutorial').onclick = () => showMenuScreen('tutorial-screen');
$('#tutorial-back').onclick = () => showMenuScreen('main-menu');
$('#tutorial-previous').onclick = () => renderTutorialSlide(state.tutorialIndex - 1);
$('#tutorial-next').onclick = () => renderTutorialSlide(state.tutorialIndex + 1);
$('#open-phase-guide').onclick = () => {
  if (state.tutorialMode && !$('#phase-guide').open) {
    const guide = $('#phase-guide');
    guide.scrollTop = 0;
    guide.showModal();
    $('#phase-guide-title').focus({ preventScroll: true });
    guide.scrollTop = 0;
  }
};
$('#phase-guide-continue').onclick = () => $('#phase-guide').close();
$('#open-decklist').onclick = () => {
  renderDeckCatalog();
  showMenuScreen('decklist-screen');
};
$('#decklist-back').onclick = () => showMenuScreen('main-menu');
$(`#change-you`).onclick = () => {
  state.you = null;
  state.npc = null;
  $('#selection-summary').hidden = true;
  $('#picker-npc').hidden = true;
  $('#picker-you').hidden = false;
  $('#start').disabled = true;
  $('#status').textContent = 'Choose your hero.';
};
$(`#change-npc`).onclick = () => {
  state.npc = null;
  $('#selection-summary').hidden = true;
  $('#picker-npc').hidden = false;
  $('#start').disabled = true;
  $('#status').textContent = 'Choose the opponent hero.';
};
$('#quit').onclick = () => {
  if ($('#phase-guide').open) $('#phase-guide').close();
  clearTimeout(state.turnTimer);
  state.turnTimer = null;
  state.humanBoard = null;
  state.you = null;
  state.npc = null;
  state.resources = 0;
  state.actionPoints = 0;
  state.turnNumber = 0;
  state.pendingPlay = null;
  state.pendingReaction = null;
  state.combatChain = null;
  state.firstGameTurn = true;
  state.phase = 'menu';
  state.tutorialMode = false;
  state.tutorialGuideKey = '';
  state.tutorialNpcNote = '';
  $('#tutorial-note').hidden = true;
  $('#open-phase-guide').hidden = true;
  for (const id of ['#stage', '#hud', '#quit']) $(id).hidden = true;
  $('#turn-panel').hidden = true;
  $('#menu').hidden = false;
  showMenuScreen('main-menu');
};
$('#deck-list-back').onclick = () => $('#deck-list').close();
$('#card-preview-back').onclick = closeCardPreview;
$('#card-preview').addEventListener('click', (event) => {
  if (event.target === event.currentTarget || event.target === $('#card-preview-image')) closeCardPreview();
});
$('#card-preview').addEventListener('close', () => {
  if (!$('#deck-list').open) setMenuLocked(false);
});
$('#card-preview-image').addEventListener('pointermove', (event) => {
  const rect = event.currentTarget.getBoundingClientRect();
  const x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
  const y = ((event.clientY - rect.top) / rect.height) * 2 - 1;
  event.currentTarget.style.transform = `perspective(1000px) rotateX(${-y * 5}deg) rotateY(${x * 5}deg) translateY(-3px)`;
});
$('#card-preview-image').addEventListener('pointerleave', (event) => { event.currentTarget.style.transform = ''; });
loadTutorial();
loadDecks();
