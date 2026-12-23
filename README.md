# Card Games

A frontend-only card game prototype. On launch, choose Flesh and Blood to open the existing Silver Age menu, or choose Magic: The Gathering to see its coming-soon screen. The Flesh and Blood game loads the product catalog from Card Vault, requests deck details when a hero is selected, and uses the checked-in deck and image backups if Card Vault is unavailable.

Choose **Silver Age (tutorial)** in the Player Against NPC menu for phase-by-phase guidance. The tutorial explains action, payment, defense, and reaction steps; highlights useful cards and zones; and describes the NPC's choices. Standard Silver Age mode remains available without the coaching overlays.

In a match, the initiative winner determines turn order. Each turn starts with 1 Action Point; the human and NPC can play numeric-cost Attack Actions or activate supported attack weapons, with cards pitched to pay when needed. Weapon cards remain equipped after their attack, obey one-/two-handed slot limits (including Kayo's one-zone limit), and their once-per-turn attack use resets each turn. The human can pitch cards from hand, defend with hand cards or equipment, and continue an open combat chain when Go Again grants an Action Point. Use **Grant Go Again** only when the attack's card text grants it; it remains a manual override for card abilities not yet automated. Use **Close combat chain** to end a multi-link chain without ending the turn.

After defenders are declared, the Reaction Step alternates priority between attacker and defender. Drag a supported reaction onto the chain to add it to the stack; resolve reactions in last-in, first-out order after both players pass. Defense Reactions add their printed Defense when they resolve. Pummel is supported as a +4 Attack Reaction (for attacks costing 2 or more) and causes a random discard if the attack hits. Damage is calculated when entering the Damage Step, after the reaction stack is empty. Attacks, reaction cards, and hand-card defenders go to the graveyard when the whole chain closes; equipment can defend only once per open chain. Pitched cards cycle at End Phase, resources are cleared, and players draw up to intellect, including the first-turn exception.

Hero and weapon ability summaries plus structured activation profiles are saved on their card entries in `ui/data/decks/` and are attached when live catalog data is loaded. Attack weapon profiles currently cover numeric weapon attacks and selected power/Go Again conditions. Other hero abilities, non-attack weapon activations (including arsenal, counter, and arcane effects), several weapon hit/end-phase triggers, non-attack actions, reaction effects not explicitly provided by card metadata, keyword restrictions (such as Dominate and Overpower), and equipment durability keywords are not yet fully automated. The deck-wide test checks that every saved hero and weapon has ability metadata, that NPC weapon loadouts are legal, and that supported weapon attack rules calculate as expected; it does not certify every card-specific effect as fully playable. See [`rules/turns.txt`](./rules/turns.txt), [`rules/combat-logic.txt`](./rules/combat-logic.txt), and [`rules/character-and-weapons.txt`](./rules/character-and-weapons.txt) for the reference rules.

## Run locally

Requires Node.js 18 or newer.

```powershell
npm install
npm run dev
npm test
```

Open http://localhost:3000.

## Refresh saved data

```powershell
npm run backup:decks
```

This refreshes `ui/data/decks/` and downloads the associated card images into `ui/assets/cards/`. Commit these files to update the offline fallback and published site.

## GitHub Pages

The `Deploy to GitHub Pages` workflow builds the static site from `ui/`, includes the d20 normal and roughness maps from `assets/textures/`, and publishes the result from `dist/` whenever `main` is updated. In the repository settings, set **Pages > Build and deployment > Source** to **GitHub Actions**. The build output is local-only and is not committed.

To build it locally, run `npm run build:pages`.