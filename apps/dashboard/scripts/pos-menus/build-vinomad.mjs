#!/usr/bin/env node
// Builds vinomad.json from the menu the owner sent (wine list with
// Takeaway / Drink In bottle prices, food and bar menu). Only that menu is
// used. Glasses of 25 / 120 / 170 ml are priced in proportion to the
// Drink In bottle (750 ml), rounded up to €0.50.
//   node scripts/pos-menus/build-vinomad.mjs
//   node scripts/pos-menus/import.mjs scripts/pos-menus/vinomad.json
import { readFileSync, writeFileSync } from "node:fs";

const OUT = new URL("./vinomad.json", import.meta.url);
const POURS = [25, 120, 170];
const BOTTLE = 750;

// country | name | style | tap | takeaway | drink in   ("-" = no price)
const WINES = `
Argentina|NORTON (SEMILLION ALTURA)|White|D2#10|21|37
Australia|VASSE FELIX (SAV.BL)|Red|D2#11|15|32
Australia|PEWSEY VALE (RIESLING)|White|D2#4|24|41
Australia|YALUMBA SAMUEL'S COLLECTION BAROSSA BUSH VINE GRENACHE 2020|Red|D4#8|32.5|52
Austria|MANTLERHOF (GRUNER VELTINER WEITGASSE)|White|D2#5|17|33
Brazil|MIOLO (TOURIGA SINGLE VINEYARD)|Red|D4#6|16|33
Canada|CLOS JORDANNE (CHARDONNAY)|White|D3.1#9|36|54
Chile|TALAMANCA SAV BLANC|White|D2#13|11|27
Chile|VIU MANET SECRET CARMENERE|Red|D4#3|18.5|35
China|CHATEAU CHANGYU MOSER XV(CAB SAV HELAN)|Red|D4#9|17|33
Cyprus|VOUNI PANAYIA (ALINA)|Red|D3#9|20|36
Cyprus|VOUNI PANAYIA (BARBA YIANNIS)|Red|D1#2|29|46
France|COTES DE GASCOGNE CLASSIC BLAN|Red|D3#4|13|29
France|BELLERUCHE COTES DU RHONE ROSE|Rosé|D4#13|14.5|30
France|MOULIN DE GASSAC PICPOUL DE PINET|White|D4.1#17|15|30.5
France|BELLERUCHE DU RHONE BLANC|White|D4.1#18|14.5|31
France|LQLC|Red|D1#10|15|32
France|LES HAUTS DE GUILLAMAN|Red|D1#3|19|36
France|DOMAINE MAIRE &FILS (ARBOIS SAVAGNIN)|White|D4.1#17|22|37
France|CHATEAU GUIRAUD BLANC|White|D4.1#19|20.5|39
France|CHATEAU DES FERRAGES MON PLAISIR|Rosé|D4#14|23|40
France|CHÂTEAU FAUT MONTEILS SAUTERNES 2009|White|D3.1#2|24|42
France|MAS AMIEL(OISEAU RARE)|Red|D1#16|25|42
France|RIESLING SCHIEFFERBERG|White|D2#3|23|42
France|D DE MALLE BORDEAUX SEC BLANC|White|D4.1#20|25|43
France|TRENEL MOULIN A VENT ROUGE|Red|D1#8|24|43
France|CHATEAU DE LA GARDINE|Red|D1#7|25|45
France|HENRI BOURGEOIS SANCERRE ROUGE "LES BARONNES"|Red|D4.1#10|27.5|47
France|CHATEAU CAILLOU D'ARTHUS GRAND CRU|Red|D1#15|29|48
France|DOMAINE DE THALABERT|Red|D1#4|34|58
France|CHEVALIER DE LASCOMBES|Red|D1#6|42|64
France|BRUNEL COTE-ROTIE 2016 ARR|Red||-|-
France|CHATEAU DES FERRAGES|Rosé|D4#14|-|-
Georgia|GEORGIAN LEGEND TSINANDALI|Red|D2#9|12|28.5
Georgia|GEORGIAN LEGEND QVERI KISI|Orange|D4#19|17|33.5
Georgia|GEORGIAN LEGEND ALAZANI SEMI SWEET|Red|D3.1#3|-|-
Germany|FRITZ WARMER|Red|D1#1|32|50
Germany|DÖNNHOF RIESLING QUALITÄTSWEIN TROCKEN 2023|White|D2#1|-|-
Greece|KIR-YIANNI (NAOUSSA CUVEE VILLAGES)|Red||16|33
Greece|MATSA ESTATE (SAVVATIANO)|White|D2#8|16|33
Greece|NAOUSSA XINOMAVRO|Red|D4#7|17|33
Hungary|ROYAL TOKAJI (DRY FURMINT)|White|D3.1#7|15|32
Italy|SAN MARZANO TRAMARI ROSE DI PRIMITIVO SALENTO IGP|Rosé|D4#11|14.5|30
Italy|SAN MARZANO VERDECA|White|D3#7|14|30.5
Italy|CASTELLO MONACI (SUSUMANIELLO SCIU)|Red|D4.1#2|14|31
Italy|SCIU SUSUMANIELLO|Red|D4.1#2|15.5|32
Italy|ELENA WALCH (LAGREIN)|Red|D4.1#9|18|33
Italy|MARCO PORELLO ROERO ARNIES|White|D4.1#15|16.5|33
Italy|COLLE VECCHIO PECORINO|White|D3#2|17.5|33.5
Italy|SIMBOLI CANNONAU DI SARDEGNA|Red|D4#1|17.5|33.5
Italy|SIMBOLI VERMENTINO DI SARDEGNA|White|D3.1#12|17.5|33.5
Italy|ELENA WALCH LAGREIN|Red|D4.1#9|18|35
Italy|DI MAJO NORANTE GRECO MOLISE|White|D3#1|19|35.5
Italy|GUIDO GOCCI GRIFONI COLLE VECHIO OFFIDA|Red||19|35.5
Italy|MARCHESI DI BAROLO BRIC AMEL SAV BLANC|White|D4.1#13|19|35.5
Italy|MARCHESI DI BAROLO BRIC AMEL NEBBIOLO|Red|D4.1#5|21|37.5
Italy|RIESLING STEFANO POLA VIGNETI DELLE DOLOMITI|White|D2#2|21|37.5
Italy|STEFANO POLA TRAMINER AROMATICO|Red|D3.1#5|21|37.5
Italy|COS ROSA DI LUPO|Rosé||22.5|39
Italy|CASTELFEDER MONT MES GEWURZTRAMINER|White|D3.1#4|23.5|42.5
Italy|MURA MURA NEBBIOLO MERCUZIO|Red|D4.1#4|26|42.5
Italy|MALVASIA ORANGE|Orange|D4#16|28|47
Italy|TINTILIA DI MAJO NORANTE|Red|D4.1#8|28|47
Italy|PROPRIETA SPERINO (UVAGGIO COSTE DELLA SESIA|Red|D4.1#6|30|48
Italy|PROPRIETA SPERINA UVAGGIO|Red|D4.1#6|32.5|51
Italy|COS ZIBIBBO IN PITHOS 2024|Orange|D4#17|32.5|52
Italy|COS PITHOS BIANCO|Orange|D4#17|31|55
Italy|LA CHIARA COLLI TORTONESI TIMORASSO|White|D4.1#14|34|56.5
Italy|SANCT VALENTIN PINOT BLANC|White|D4.1#11|47.5|68
Italy|CASA E.DI MIRAFIORE (LANGHE NASCETTA)|White|D4.1#11|-|-
Lebanon|CHATEAU OUMSIYAT MERWAH|White|D3#7|18|34.5
Lebanon|CHATEAU KA BLANC|White|D3#6|20.5|37
Malta|1919 GELLEWZA|Red|D4.1#7|18|32
Malta|1919 GIRGENTINA|White|D3#3|18|32
Malta|1919 ROSE|Rosé|D4#12|18|32
Malta|LAURENTI MERLOT|Red|D4.1#1|17|32
Malta|LAURENTI SAUVIGNON BLANC|White|D2#14|17|32
Malta|BLANC DE CHEVAL|White|D3#8|20.5|33
Malta|ANTONIN BLANC|White|D3.1#10|21|34
Malta|ANTONIN ROUGE|Red|D4.1#3|21|34
Malta|CHEVAL FRANC|Red|D1#13|20.5|34
Malta|MARNISI|Red|D1#9|27.5|45
Malta|GUZE WHITE LATE HARVEST|White|D3.1#1|29.5|49
Malta|GRAND MAITRE 2013|Red|D1#11|90|100
Malta|MARKUS DIVINUS (ZAREN SKIN CONTACT)|Orange|D4#18|-|-
New Zealand|CLOS HENRY SAUV BLANC|White|D2#12|20|36.5
Portugal|ALVARINHO CLASSICO|White|D2#6|15.5|32.5
South Africa|SPIER (CHENIN BLANC)|White|D3.1#11|13.5|30
South Africa|SPIER PINOTAGE|Red|D4#10|13.5|30
Spain|ACUSTIC CELLER (ACUSTIC ROAST)|Red|D4#15|16|33
Spain|ENBLANCO ORANGE WINE|Orange||16.5|33
Spain|ONIX CLASSIC BLANC PRIORAT|White||16.5|33
Spain|CABALLITO DEL DIABLO MONTEMUNDO VERDEJO|White|D3#12|17|33.5
Spain|MAR DE FRADES ALBARINO RIAS BAIXAS|White|D2#7|22.5|41
Spain|TINTO PESQUERA CRIANZA|Red|D1#5|28|47
Spain|AUTOCTON CELLER (AUTOCTON BLANC)|White|D3#10|-|-
United States|GALLO SIGNATURE|Red||54|82
Uruguay|GIMENEZ MENDEZ (ARINAROA ALTA RES)|Red||22|37
`;

// category | name | price | description   (options in a separate table)
const ITEMS = `
Wine Bites|Freshly Baked Ciabatta|5|Served with Maltese extra virgin olive oil
Wine Bites|Mix of olives|5.5|
Sharing Boards|Cheese board|16|
Sharing Boards|Charcuterie board|16|
Sharing Boards|Cheese & charcuterie board (large)|32|
Sharing Boards|Build your own board|0|Create your perfect cheese & charcuterie selection: set the price when selling
Starters|Cantabrian anchovy toast|10|Tomato butter, chives, EVOO
Starters|Padrón peppers with smoked salt|11|
Starters|Pulled pork croquettes (4 pieces)|12|
Starters|Crispy garlic & herb jalapeño poppers|14|Cream cheese, mozzarella, garlic, smoked paprika
Starters|Beef tostada|14|Beef, lettuce, onion, tomato, Mexican crema, coriander
Starters|Crispy smelt fish|14|Garlic aioli, lemon, fresh herbs
Starters|Spicy beef tartare tostada|16|
Starters|Quesadilla|16|Tortilla, salsa, pico de gallo, mozzarella cheese
Starters|Nachos|16|Pico de gallo, jalapeño, mozzarella cheese, guacamole
Starters|Octopus tostada|17|Charred octopus, guacamole, lettuce, onion, jalapeño, lime, coriander
Starters|Croque monsieur|20|Beef tartare, gruyère cheese, kimchi aioli, truffle oil
Starters|Bone marrow with beef tartare & blue cheese|20|Josper roasted
Cheese Corner|4 Types of parmesan with jam|14|
Cheese Corner|Grilled provolone cheese (Provoleta)|14|Josper-grilled Provoleta, oregano, chili, cherry tomatoes, chimichurri
Cheese Corner|Roasted cheese blend · Mushroom|14|Roasted blend of our finest cheeses, mushroom infusion
Cheese Corner|Roasted cheese blend · Pepperoni|14|Roasted blend of our finest cheeses, pepperoni infusion
Cheese Corner|Baked camembert with jam, walnuts & honey|14|
Cheese Corner|Roasted scamorza|14|Onion confit
Cheese Corner|Baked feta with olives & sun-dried tomatoes|14|
Cheese Corner|Baked goat cheese|14|Honey, crushed red peppers
Cheese Corner|Baked feta with spicy sausage|14|Pork spicy sausage, olive oil, thyme
Cheese Corner|Roasted cheese blend · Shrimp|15|Roasted blend of our finest cheeses, shrimp infusion
Salads|Vinomad Caesar salad|14|Romaine hearts, anchovies, shaved parmesan cheese, roasted tomatoes, croutons, house-made Caesar dressing
Salads|Roasted beet salad|14|Beet slices accompanied by rocket, walnuts, feta cheese in homemade Greek yogurt
Salads|Wedge salad|14|Iceberg lettuce served with blue cheese crumbles, red onions, cherry tomatoes, oven-roasted prosciutto, blue cheese dressing
Salads|Caesar salad with chicken|17|Romaine hearts, anchovies, shaved parmesan cheese, roasted tomatoes, croutons, house-made Caesar dressing, grilled chicken
Josper — Charcoal Oven|Grilled chicken breast topped with garlic cream sauce|24|
Josper — Charcoal Oven|Pork skewers|24|Red bell pepper sauce, herbs
Josper — Charcoal Oven|Patagonian-style sea bream|26|Fresh sea bream marinated in ginger & garlic, coated with our house-made vegan mayonnaise, Josper baked, finished with our vibrant homemade chimichurri sauce
Josper — Charcoal Oven|Sea bream with roasted vegetables & caper sauce|26|Josper-grilled
Josper — Charcoal Oven|Grilled pork chop with melted goat cheese|26|Chilli flakes, honey
Josper — Charcoal Oven|Grilled octopus|26|Roasted potatoes, asparagus, chimichurri, charred lemon
Pork Ribs|Classic ribs · 500 g|26|Slow-cooked for 12 hours until tender & juicy
Pork Ribs|Ribs with blue cheese and pepperoni · 500 g|26|Slow-cooked for 12 hours until tender & juicy
Pork Ribs|Chimichurri ribs · 500 g|26|Slow-cooked for 12 hours until tender & juicy
Tagliata & Steaks|Classic tagliata|28|Served with grilled tomatoes, pepper sauce & fries
Tagliata & Steaks|House signature tagliata|28|Served with bell pepper sauce, fresh onions, parsley, rucola, fries
Tagliata & Steaks|Truffle tagliata|30|Truffle oil, Grana Padano, rucola & fries
Tagliata & Steaks|Blue cheese tagliata|32|Enriched with creamy blue cheese sauce, fresh blue cheese crunch, rucola & fries
Tagliata & Steaks|Sirloin steak|32|Topped with homemade chimichurri sauce and served with fries
Tagliata & Steaks|Rib eye steak|33|Served with pepper sauce and fries
Burgers|Veggie burger|14|Breaded veggie patty, lettuce, basil oil, tomato, Red Leicester cheese
Burgers|Classic American burger|17|Beef patty, lettuce, tomato, pickles, Jay sauce, cheddar cheese, sesame seed bun
Burgers|Cheesy smashed burger|20|Sesame seed bun, beef patty, cheddar cheese, pickles, onions, ketchup, mustard
Burgers|Truffle burger|22|Beef patty, lettuce, onion confit, truffle sauce, provolone cheese
Sauces|Pepper sauce|3|
Sauces|Chimichurri|3|
Sauces|Garlic-cream sauce|3|
Sauces|Blue cheese sauce|3|
Sauces|Red bell pepper sauce|3|
Sides|Roasted potato|3|
Sides|Roasted vegetables|3|
Sides|Green salad|3|
Sides|Fries|3|
Sides|Sweet potato fries|4|
Sides|Josper corn ribs|6|
Kids' Menu|Vegetable sticks|4|
Kids' Menu|Four mozzarella sticks|4|
Kids' Menu|Chicken nuggets with fries|6|
Kids' Menu|Cheese quesadilla|8|
Kids' Menu|Grilled chicken breast with fries|8|
Desserts|Homemade desserts|0|Our homemade desserts change regularly: set the price when selling
Beer|Helles Lager|3.75|5% ABV · 15 IBU · Pale gold and clear, soft bready malt nose, gentle floral hop notes; smooth, light and crisp
Beer|IPA|3.75|5.8% ABV · 50 IBU · Four hop additions on a solid malt base: well-balanced, malty, crisp hops and a fruity nose
Classic Cocktails|Kinnie Fizz|8|Gin, Elderflower, Lemon, Kinnie
Classic Cocktails|Strawberry Sour|9|Strawberry Gin, Lemon, Strawberries
Classic Cocktails|Mai Tai|9|White Rum, Dark Rum, Triple Sec, Lime, Orgeat
Classic Cocktails|Negroni|9|Campari, Gin, Sweet Vermouth
Classic Cocktails|Mojito|9|
Classic Cocktails|Whisky Sour|9|Bourbon, Lime, Simple Syrup
Classic Cocktails|London/Moscow Mule|9|Vodka, Lemon, Ginger Beer
Classic Cocktails|Margarita|8|Tequila, Lime, Triple Sec
Classic Cocktails|Long Island Iced Tea|9|Vodka, Rum, Tequila, Triple Sec, Sweet & Sour Mix, Cola
Classic Cocktails|Cuba Libre|9|White Rum, Lime, Cola
Classic Cocktails|Aperol Spritz|9|Prosecco, Aperol, Soda Water
Classic Cocktails|Piña Colada|9|White Rum, Coconut, Pineapple Juice
Classic Cocktails|Bellini|9|Peach Pure, Prosecco
Classic Cocktails|Tequila Sunrise|9|Tequila, Orange Juice, Grenadine
Signature Cocktails|Espresso Martini|10|Vodka, Coffee Liqueur, Espresso
Signature Cocktails|Tikimad|10|White Rum, Dark Rum, Pineapple, Blackberries, Mango, Lime
Signature Cocktails|Hoppy Blueberry|10|Blueberries, Strawberry, Gin, Lemon, Golden Ale
Signature Cocktails|Pornstar Martini|10|Vanilla Vodka, Passoã, Passion Fruit, Lime
Signature Cocktails|Passion Fruit Spritz|10|Prosecco, Aperol, Passion Fruit, Passoã
Signature Cocktails|Iparol Spritz|7|0.56 L · Aperol, Passion Fruit, Orange Bitters, Valletta Beer
Signature Cocktails|Wild Agave|12|Mezcal, Agave, Passion Fruit, Lime, Orange Bitters, Sugar
Signature Cocktails|Don Coco|10|Don Papa Rum, Coconut, Lime, Rosemary, Ginger Beer
Signature Cocktails|Mezcal Old Fashioned|12|Mezcal, Agave, Timur Berry
Gin & Tonic|Bombay|9|40% ABV · 50 ml with premium tonic / mixer
Gin & Tonic|Tanqueray|9|43.1% ABV · 50 ml with premium tonic / mixer
Gin & Tonic|Ampersand Strawberry Gin|9|37.5% ABV · 50 ml with premium tonic / mixer
Gin & Tonic|Gordon's Pink|9|37.5% ABV · 50 ml with premium tonic / mixer
Gin & Tonic|Nordes Gin|10|40% ABV · 50 ml with premium tonic / mixer
Gin & Tonic|Gin Mare|10|42.7% ABV · 50 ml with premium tonic / mixer
Gin & Tonic|Hendrick's|10|44% ABV · 50 ml with premium tonic / mixer
Gin & Tonic|Monkey 47|10|47% ABV · 50 ml with premium tonic / mixer
Vodka|Smirnoff|3.5|
Vodka|Absolut|3.5|
Vodka|Grey Goose|5|
Vodka|Belvedere|5|
Tequila|Jose Cuervo Silver|3.75|
Tequila|Jose Cuervo Gold|4|
Rum|Don Papa|5|
Rum|Bacardi White|3.5|
Rum|Captain Morgan Spiced|3.5|
Rum|Captain Morgan Dark|3.5|
Rum|Bumbu|5|
Rum|Kraken|5|
Whiskey|Woodford Reserve|5|
Whiskey|Johnnie Walker Red Label|3.5|
Whiskey|Johnnie Walker Black Label|4.5|
Whiskey|Jack Daniels|3.5|
Whiskey|Jameson|3.5|
Whiskey|Jim Beam|3.5|
Whiskey|Glenfiddich 12|6|
Whiskey|Glenmorangie 12|6|
Whiskey|Glenlivet 12|6.5|
Whiskey|Laphroaig 10|6.5|
Whiskey|Ardbeg 10|8.5|
Whiskey|Nikka From the Barrel|9.5|
Whiskey|Macallan 12 Double Cask|12|
Shots|Baby Guinness|3.5|Kahlua, Baileys
Shots|B52|3.5|Kahlua, Baileys, Triple sec
Shots|Buttery Nipple|3.5|Peach Schnapps, Baileys
Shots|Amaretti|3.5|Amaretto, Jameson
`;

// name → [group name, [option, extra price]…]
const OPTIONS = {
  "Cheese board": ["Size", ["Small", 0], ["Large", 16]],
  "Charcuterie board": ["Size", ["Small", 0], ["Large", 16]],
  Quesadilla: ["Filling", ["Beef", 0], ["Chicken", 0]],
  Nachos: ["Filling", ["Beef", 0], ["Chicken", 0], ["Veg", 0]],
  "Classic ribs · 500 g": [
    "Sauce",
    ["BBQ", 0],
    ["Bell pepper sauce", 0],
    ["Inferno (extra hot)", 0],
  ],
  Mojito: [
    "Flavour",
    ["Classic", 0],
    ["Strawberry", 0],
    ["Raspberry", 0],
    ["Mango", 0],
    ["Passion Fruit", 0],
  ],
  "Helles Lager": ["Size", ["0.28 L", 0], ["0.56 L", 2.25]],
  IPA: ["Size", ["0.28 L", 0], ["0.56 L", 2.25]],
};

const COLORS = {
  "Wine Bites": "#c96442",
  "Sharing Boards": "#a4652a",
  Starters: "#c96442",
  "Cheese Corner": "#d4a017",
  Salads: "#5c8a3a",
  "Josper — Charcoal Oven": "#8b3a1e",
  "Pork Ribs": "#7a4b2a",
  "Tagliata & Steaks": "#7a4b2a",
  Burgers: "#7a4b2a",
  Sauces: "#8a8a5c",
  Sides: "#8a8a5c",
  "Kids' Menu": "#3b8ea5",
  Desserts: "#b5838d",
  Beer: "#d9a441",
  "Classic Cocktails": "#c2457a",
  "Signature Cocktails": "#c2457a",
  "Gin & Tonic": "#3b5ba5",
  Vodka: "#6b4f9e",
  Tequila: "#6b4f9e",
  Rum: "#6b4f9e",
  Whiskey: "#6b4f9e",
  Shots: "#9e4f6b",
  "White Wine": "#c9b458",
  "Red Wine": "#7b1e2b",
  "Rosé Wine": "#e07a8f",
  "Orange Wine": "#d98b3a",
};

const slug = (s) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

const SMALL = new Set([
  "de",
  "du",
  "des",
  "di",
  "del",
  "la",
  "le",
  "les",
  "a",
  "in",
  "delle",
  "della",
]);
// "CHATEAU DE LA GARDINE" → "Chateau de la Gardine"
const title = (s) =>
  s
    .toLowerCase()
    .replace(/[\p{L}\d'’]+/gu, (w, i) =>
      i > 0 && SMALL.has(w) ? w : w[0].toUpperCase() + w.slice(1)
    )
    .replace(/\b(Xv|Igp|Ii|Iii)\b/g, (m) => m.toUpperCase());

const up50 = (n) => Math.ceil(n * 2 - 1e-9) / 2;
const num = (s) => (s === "-" || s === "" ? null : Number(s));

const ids = new Set();
const uniqueId = (base) => {
  let id = base.slice(0, 64);
  for (let i = 2; ids.has(id); i++) {
    id = `${base.slice(0, 60)}-${i}`;
  }
  ids.add(id);
  return id;
};

const modifiers = (name) => {
  const o = OPTIONS[name];
  if (!o) {
    return {};
  }
  const [group, ...opts] = o;
  return {
    modifiers: [
      {
        id: slug(group),
        name: group,
        required: true,
        multiple: false,
        active: true,
        options: opts.map(([n, price]) => ({
          id: slug(n),
          name: n,
          price,
          active: true,
        })),
      },
    ],
  };
};

const products = [];

for (const line of ITEMS.trim().split("\n")) {
  const [category, name, price, description] = line.split("|");
  const p = Number(price);
  products.push({
    id: uniqueId(`vin-${slug(category)}-${slug(name)}`),
    name,
    category,
    price: p,
    color: COLORS[category],
    available: p > 0,
    unit: "un",
    trackStock: false,
    stock: 0,
    minStock: 0,
    ...(description ? { description } : {}),
    ...modifiers(name),
  });
}

const STYLE = { Red: "red", White: "white", Rosé: "rose", Orange: "orange" };
for (const line of WINES.trim().split("\n")) {
  const [country, raw, style, tap, takeaway, drinkIn] = line.split("|");
  const category = `${style} Wine`;
  const name = title(raw);
  const bottle = num(drinkIn);
  const away = num(takeaway);
  products.push({
    id: uniqueId(`vin-${slug(category)}-${slug(raw)}`),
    name,
    category,
    price: bottle ?? 0,
    color: COLORS[category],
    // No price on the menu: kept in the list, not sold until it has one
    available: bottle !== null,
    unit: "garrafa",
    trackStock: true,
    stock: 0,
    minStock: 1,
    country,
    wine: {
      color: STYLE[style],
      country,
      bottleMl: BOTTLE,
      ...(tap ? { tap } : {}),
      ...(away === null ? {} : { takeaway: away }),
      pours:
        bottle === null
          ? []
          : POURS.map((ml) => ({ ml, price: up50((bottle * ml) / BOTTLE) })),
    },
  });
}

// Bottles and drinks from the stock count that are not on the menu yet
// (vinomad-extra.json): listed with no price, not sold until priced. Same
// name as their stock item.
const EXTRA_COLORS = {
  "More Wines": "#7b1e2b",
  "Sparkling Wine": "#c9b458",
  "Dessert & Fortified Wine": "#a0522d",
  "Liqueurs & Amari": "#9e4f6b",
  "Brandy & Grappa": "#6b4f9e",
  "Soft Drinks & Water": "#3b8ea5",
};
const extra = JSON.parse(
  readFileSync(new URL("./vinomad-extra.json", import.meta.url), "utf8")
);
const known = new Set(products.map((p) => p.name.toLowerCase()));
for (const e of extra) {
  if (known.has(e.name.toLowerCase())) {
    continue;
  }
  products.push({
    id: uniqueId(`vin-${slug(e.category)}-${slug(e.name)}`),
    name: e.name,
    category: e.category,
    price: 0,
    color: COLORS[e.category] ?? EXTRA_COLORS[e.category] ?? "#8a8a8a",
    available: false,
    unit: e.unit,
    trackStock: true,
    stock: 0,
    minStock: 0,
    ...(e.wine ? { wine: e.wine } : {}),
  });
}

const old = JSON.parse(readFileSync(OUT, "utf8"));
const menu = {
  company: "vinomad",
  currency: "EUR",
  profile: old.profile,
  products,
};
writeFileSync(OUT, `${JSON.stringify(menu, null, 1)}\n`);
const count = (f) => products.filter(f).length;
console.log(
  `${products.length} produtos: ${count((p) => p.wine)} vinhos (${count((p) => p.wine && !p.available)} sem preço), ${count((p) => !p.wine)} comidas e bebidas`
);
