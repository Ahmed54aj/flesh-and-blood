import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getCardAbility } from '../ui/script/character-weapon-rules.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DECKS = path.join(ROOT, 'ui', 'data', 'decks');

async function main() {
  const directories = await fs.readdir(DECKS, { withFileTypes: true });
  let enrichedCards = 0;

  for (const directory of directories.filter((entry) => entry.isDirectory())) {
    const deckDirectory = path.join(DECKS, directory.name);
    const filenames = await fs.readdir(deckDirectory);
    for (const filename of filenames.filter((entry) => entry.endsWith('.json'))) {
      const filePath = path.join(deckDirectory, filename);
      const deck = JSON.parse(await fs.readFile(filePath, 'utf8'));
      let changed = false;
      for (const card of deck.cards || []) {
        const ability = getCardAbility(card.printed_name, card.printed_typebox);
        if (!ability) continue;
        card.ability = ability;
        enrichedCards++;
        changed = true;
      }
      if (changed) await fs.writeFile(filePath, `${JSON.stringify(deck, null, 2)}\n`);
    }
  }
  console.log(`Saved ability details on ${enrichedCards} hero and weapon card entries.`);
}

main().catch((error) => {
  console.error('Could not enrich saved deck card data:', error);
  process.exitCode = 1;
});
