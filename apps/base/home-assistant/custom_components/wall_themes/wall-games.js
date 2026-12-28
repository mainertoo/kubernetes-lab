/* wall-games — the family wall's Games page (custom:wall-games-card).
 * A menu of simple touch games: Wordle (daily, practice or 2 players), Sudoku, Tic-tac-toe, Crossword, Word finder,
 * Rare Finds, Mastermind, Battleship (both against the wall or 2 players), Globle (find the country; guesses turn
 * redder the closer they are; outlines from Natural Earth, public domain, in wall-games-globle.js), Hangman,
 * Solitaire (Klondike, draw 1 or 3), Poople (a daily word ladder to POOP, after poople.io), Pool (8-ball or 9-ball) and
 * Mini golf (nine holes drawn here), both top-down on a canvas with simple ball physics, and Chess (full rules; the
 * wall plays at three levels with its own small search engine, run in a Web Worker so the screen keeps responding),
 * Checkers (same idea, American rules) and Cribbage (to 121, hands counted automatically).
 * Rare Finds is our own take on rarity trivia like Krillion, with its own questions.
 * Everything runs in the page: puzzles are generated here (Sudoku with one solution, crosswords
 * laid out from the clue list below), games in progress are kept in this browser's localStorage.
 * Letter games bring their own on-screen keys, so the wall's system keyboard never opens, and a microphone key that
 * takes a spoken answer through the wall's Echo Dot (assist_satellite.ask_question returns what was said).
 * Word lists and clues were written for this page. */
(() => {
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const rnd = (n) => Math.floor(Math.random() * n);
const shuffle = (a) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const store = {
  get(k, d) { try { const v = localStorage.getItem("wall-games-" + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem("wall-games-" + k, JSON.stringify(v)); } catch { /* full or blocked: play on without saving */ } },
};
const today = () => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
// ── High scores: top 10 per board, kept in this browser's localStorage (wall-games-hs-<board>) ──
const BOARDS = {
  rare: { title: "Rare Finds", unit: "points", high: true },
  "mm-classic": { title: "Mastermind", unit: "tries", high: false },
  "mm-master": { title: "Mastermind · Master", unit: "tries", high: false },
  bs: { title: "Battleship vs Wall", unit: "shots", high: false },
  globle: { title: "Globle", unit: "guesses", high: false },
  poople: { title: "Poople (no hints)", unit: "over par", high: false },
  "sol-1": { title: "Solitaire · Draw 1", unit: "moves", high: false },
  "sol-3": { title: "Solitaire · Draw 3", unit: "moves", high: false },
  golf: { title: "Mini golf (9 holes)", unit: "strokes", high: false },
  "chess-1": { title: "Chess · beat the Easy wall", unit: "moves", high: false },
  "chess-2": { title: "Chess · beat the Medium wall", unit: "moves", high: false },
  "chess-3": { title: "Chess · beat the Hard wall", unit: "moves", high: false },
  "ck-1": { title: "Checkers · beat the Easy wall", unit: "moves", high: false },
  "ck-2": { title: "Checkers · beat the Medium wall", unit: "moves", high: false },
  "ck-3": { title: "Checkers · beat the Hard wall", unit: "moves", high: false },
  crib: { title: "Cribbage · biggest win over the wall", unit: "points", high: true },
  crib3: { title: "Cribbage 3-handed · biggest win", unit: "points", high: true },
};
const hs = {
  list: (b) => store.get("hs-" + b, []),
  date: () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; },
  better: (b, x, y) => (BOARDS[b].high ? x > y : x < y),
  qualifies(b, score) { const L = hs.list(b); return L.length < 10 || hs.better(b, score, L[L.length - 1].score); },
  add(b, e) {
    const L = [...hs.list(b), e], B = BOARDS[b];
    L.sort((x, y) => (B.high ? y.score - x.score : x.score - y.score) || x.t - y.t);   // ties: the earlier score stays ahead
    store.set("hs-" + b, L.slice(0, 10)); return L.indexOf(e);
  },
};
const dayNo = () => Math.floor(new Date().setHours(12, 0, 0, 0) / 864e5);

// ── Dictionary for two-player Wordle (wall-games-dict.js, public-domain Webster's word list), loaded on first use ──
let DICT = null;
async function loadDict() {
  if (DICT) return DICT;
  if (!window.WALL_GAMES_DICT) await import("/wall_themes/wall-games-dict.js?v=1").catch((err) => console.warn("wall-games: no dictionary", err));
  const W = window.WALL_GAMES_DICT; if (!W) return null;
  const set = (str, n) => { const x = new Set(); for (let i = 0; i < str.length; i += n) x.add(str.slice(i, i + n)); return x; };
  DICT = { 3: set(W.w3, 3), 4: set(W.w4, 4), 5: set(W.w5, 5) };
  return DICT;
}
function isWord(word) {   // in the list, one of the game's own words, or a plural / past tense of a listed word
  const w = word.toLowerCase(), D = DICT;
  if (!D) return true;   // list could not load: do not block the game
  return D[5].has(w) || WORDS.includes(word.toUpperCase()) ||
    (/(s|d)$/.test(w) && D[4].has(w.slice(0, 4))) || (/(es|ed)$/.test(w) && D[3].has(w.slice(0, 3)));
}

// ── Word lists ──
const WORDS = `apple beach bread brick brush candy chair chalk charm cheer chess chick child clock cloud clown coast couch crane cream
crown dance dream drink eagle earth fairy feast field flame flock float flour flute frost fruit ghost giant glass globe grape grass green
happy heart honey horse house juice jolly knife laugh lemon light lunch magic mango maple march melon money month mouse music night ocean
olive onion otter paint panda paper party peach pearl piano pilot pizza plant plate plume point pound puppy queen quiet radio raven river
robin round salad scarf shark sheep shell shine shirt shoes skate skirt sleep slide smile snack snake snowy socks space spoon sport stamp
stars steam stone storm story sugar sunny sweet swing table tiger toast tooth torch tower train treat truck tulip uncle water whale wheel
world yacht zebra acorn alarm angel arrow badge bagel baker basil berry bison blaze bloom board brave bunny cabin camel canoe cargo cedar
cider cliff coral crisp daisy diner dough eager elbow fable fancy fence gecko glove goose gravy guide habit hatch hazel hippo igloo ivory
jelly jewel kayak koala lasso latch lilac llama lodge lucky lunar merry metal moose mossy noble novel nurse oasis orbit pansy pecan penny
petal pinch plaza polar prism quilt ranch relay ridge roast rusty sauce scout shade sheet shore sixty solar spice spark squid stack swamp
sword syrup tango teeth thumb trail trunk twirl unity vapor vivid wagon waltz waves woods yeast young zesty blend chart cocoa crumb flash
frame grill hike joker lodge ninja pouch quest score smart sneak spray swift tribe witty`.split(/\s+/).filter((w) => /^[a-z]{5}$/.test(w)).map((w) => w.toUpperCase());

const CLUES = `CAT|Purring pet;DOG|Barking pet;SUN|Star at the center of our solar system;MOON|It circles the Earth;STAR|Twinkling light in the night sky;TREE|Has a trunk, branches and leaves
APPLE|Red or green fruit that grows on trees;BANANA|Long yellow fruit;ORANGE|Citrus fruit that is also a color;PIZZA|Cheesy pie cut into slices;TACO|Folded tortilla with fillings;BREAD|Baked loaf for sandwiches
CHEESE|Made from milk, loved by mice;COOKIE|Sweet treat, often chocolate chip;SNOW|Frozen flakes from the sky;RAIN|Water falling from clouds;CLOUD|Fluffy white shape in the sky;OCEAN|Huge body of salt water
RIVER|Flowing body of fresh water;MOUNTAIN|Very tall landform;BEACH|Sandy shore;ISLAND|Land with water all around;DESERT|Dry, sandy place;FOREST|Lots of trees growing together
PIANO|Instrument with black and white keys;GUITAR|Six-string instrument;DRUM|You hit it with sticks;VIOLIN|Played with a bow under the chin;SOCCER|Sport with a round ball and two goals;HOCKEY|Sport on ice with sticks and a puck
TENNIS|Sport with rackets and a net;GOLF|Sport with clubs and eighteen holes;BASEBALL|Sport with bats, bases and home runs;PUCK|Rubber disc in hockey;GOAL|A score in soccer or hockey;SKATE|Glide on ice
SLED|Ride it down a snowy hill;KITE|Flies on a string in the wind;BIKE|Two wheels and pedals;TRAIN|Runs on tracks;PLANE|Flies passengers through the sky;BOAT|Floats on water
TRUCK|Big vehicle for hauling things;ROCKET|Blasts off into space;ROBOT|Machine that follows instructions;CASTLE|Home of kings and queens;DRAGON|Fire-breathing creature of legend;WIZARD|Magician with a wand and a pointy hat
PIRATE|Sailor who hunts for treasure;TREASURE|Chest of gold and jewels;MAP|Shows you the way;CLOCK|Tells the time;BOOK|Pages that tell a story;PENCIL|Writing tool with an eraser
ERASER|Removes pencil marks;SCHOOL|Place where you learn;TEACHER|Person who leads the class;FRIEND|Someone you like spending time with;FAMILY|The people you live with;HOUSE|Building where a family lives
KITCHEN|Room where meals are cooked;GARDEN|Where flowers and vegetables grow;WINDOW|Glass you can see through in a wall;DOOR|Open it to enter a room;BED|Where you sleep;PILLOW|Soft place to rest your head
BLANKET|Keeps you warm in bed;LAMP|Gives light on a table;PHONE|Call someone with it;GAME|Something you play to win;PUZZLE|Pieces that fit together;LION|King of the jungle
TIGER|Big striped cat;ELEPHANT|Animal with a trunk;GIRAFFE|Animal with a very long neck;ZEBRA|Black and white striped animal;MONKEY|Animal that loves bananas;PENGUIN|Bird that swims but cannot fly
OWL|Wise bird that hoots at night;EAGLE|Big bird with sharp eyes;SHARK|Ocean hunter with a fin;WHALE|Largest animal in the sea;DOLPHIN|Smart, playful sea mammal;OCTOPUS|Sea creature with eight arms
TURTLE|Reptile that carries its shell;FROG|Green hopper that croaks;BEE|Buzzing insect that makes honey;HONEY|Sweet and sticky, made by bees;SPIDER|Eight legs and a web;BUTTERFLY|Insect with colorful wings
HORSE|Animal you can ride;COW|Farm animal that gives milk;PIG|Farm animal that oinks;SHEEP|Farm animal with wool;DUCK|Bird that quacks;RABBIT|Hopper with long ears
MOUSE|Small squeaky animal;BEAR|Big furry animal that sleeps all winter;WOLF|Howls at the moon;FOX|Clever orange animal with a bushy tail;DEER|Animal with antlers;RED|Color of a stop sign
BLUE|Color of a clear sky;GREEN|Color of grass;YELLOW|Color of a lemon;PURPLE|Color of grapes;WINTER|Coldest season;SUMMER|Hottest season
SPRING|Season when flowers bloom;AUTUMN|Season of falling leaves;MONDAY|First day of the school week;FRIDAY|Last day of the school week;BIRTHDAY|Day for cake and candles;CAKE|Dessert with candles on top
CANDLE|Wax with a flame;GIFT|A present;SANTA|Brings presents on Christmas Eve;REINDEER|Pulls the sleigh;SNOWMAN|Made from three big snowballs;MITTEN|Glove without fingers
SCARF|Wrap it around your neck;HAT|Goes on your head;SHOE|Goes on your foot;SOCK|Goes on before your shoe;JACKET|Light coat;UMBRELLA|Keeps you dry in the rain
RAINBOW|Colorful arc after a storm;THUNDER|Loud boom in a storm;WIND|Moving air;VOLCANO|Mountain that can erupt;PLANET|Earth is one;EARTH|Our home planet
MARS|The red planet;COMET|Icy space traveler with a tail;ALIEN|Visitor from another planet;WATER|You drink it and swim in it;MILK|White drink from cows;JUICE|Drink squeezed from fruit
SOUP|Hot meal in a bowl;SALAD|Bowl of leafy greens;EGG|Laid by a hen;BACON|Crispy breakfast strips;PANCAKE|Flat breakfast cake;SYRUP|Sweet topping for pancakes
BURGER|Patty in a bun;FRIES|Potato sticks;NOODLE|Long strand of pasta;RICE|Small white grains;CORN|Yellow kernels on a cob;CARROT|Orange vegetable rabbits love
POTATO|Mashed, baked or fried;TOMATO|Red fruit used in ketchup;LEMON|Sour yellow fruit;GRAPE|Grows in bunches on a vine;CHERRY|Small red fruit with a pit;MELON|Big juicy fruit with a rind
DOCTOR|Helps you when you are sick;NURSE|Cares for patients;CHEF|Cooks in a restaurant;FARMER|Grows crops and raises animals;PILOT|Flies the plane;ARTIST|Paints pictures
SINGER|Performs songs;DANCER|Moves to the music;FIRE|Hot flames;LADDER|Climb it to reach high places;HAMMER|Tool for nails;NAIL|Hammer it in
SAW|Tool that cuts wood;GLUE|Sticky stuff for crafts;PAINT|Color for walls and pictures;BRUSH|Paint with it;CRAYON|Wax coloring stick;MUSIC|Songs and melodies
SONG|Music with words;DANCE|Move to the beat;MOVIE|Film you watch;POPCORN|Movie-night snack;CAMERA|Takes pictures;SMILE|Happy face
LAUGH|What a funny joke makes you do;HUG|Squeeze with your arms;DREAM|Happens while you sleep;NIGHT|Time when it is dark;MORNING|Start of the day;NOON|Middle of the day
CROWN|What a king wears;KNIGHT|Wears armor and rides a horse;IGLOO|House made of snow blocks;SLIDE|Playground ride down;SWING|Playground seat that goes back and forth;BALLOON|Fill it with air and tie it`
  .split(/[;\n]/).map((s) => s.trim().split("|")).filter((p) => p.length === 2 && /^[A-Z]{3,9}$/.test(p[0]));

const THEMES = {
  Animals: "LION TIGER BEAR ZEBRA MONKEY GIRAFFE ELEPHANT PANDA KOALA RABBIT TURTLE PENGUIN",
  Food: "PIZZA TACO BURGER PASTA SALAD SOUP BREAD CHEESE APPLE BANANA COOKIE CAKE",
  Sports: "SOCCER HOCKEY TENNIS GOLF BASEBALL FOOTBALL SKATING SKIING SWIMMING BOXING RUGBY CYCLING",
  Winter: "SNOW SLED SKATES MITTENS SCARF SNOWMAN ICICLE FROST COCOA BLIZZARD IGLOO HOCKEY",
  Space: "PLANET STAR MOON COMET ROCKET GALAXY ORBIT ASTEROID SATURN MARS JUPITER ALIEN",
  Ocean: "WHALE SHARK DOLPHIN OCTOPUS CORAL WAVE CRAB SEAHORSE STARFISH TURTLE SQUID OYSTER",
  Holidays: "SANTA REINDEER SLEIGH GIFTS TREE STAR ELF CANDY COOKIES STOCKING WREATH ANGEL",
  School: "PENCIL ERASER BOOK RULER TEACHER RECESS LUNCH MATH SCIENCE READING ART MUSIC",
};

const GAMES = [
  { id: "wordle", name: "Wordle", icon: "mdi:alpha-w-box", color: "#6aaa64", blurb: "Find the five-letter word in six tries" },
  { id: "sudoku", name: "Sudoku", icon: "mdi:grid", color: "#3b82f6", blurb: "Fill every row, column and box with 1 to 9" },
  { id: "ttt", name: "Tic-tac-toe", icon: "mdi:pound", color: "#ef4444", blurb: "Three in a row, against a friend or the wall" },
  { id: "cross", name: "Crossword", icon: "mdi:checkerboard", color: "#8b5cf6", blurb: "A new mini crossword every time" },
  { id: "search", name: "Word finder", icon: "mdi:text-search", color: "#E2A03F", blurb: "Find the hidden words in the letters" },
  { id: "rare", name: "Rare Finds", icon: "mdi:diamond-stone", color: "#0ea5e9", blurb: "Name things on a timer; rarer right answers score more" },
  { id: "mm", name: "Mastermind", icon: "mdi:circle-multiple", color: "#ec4899", blurb: "Crack the secret color code; Master mode for 5 pegs" },
  { id: "bs", name: "Battleship", icon: "mdi:ferry", color: "#0f766e", blurb: "Sink the fleet, against the wall or a friend" },
  { id: "globle", name: "Globle", icon: "mdi:earth", color: "#dc2626", blurb: "Find the mystery country; guesses go redder as you get closer" },
  { id: "hang", name: "Hangman", icon: "mdi:human-handsup", color: "#7c3aed", blurb: "Guess the word one letter at a time, or say it" },
  { id: "sol", name: "Solitaire", icon: "mdi:cards-playing-spade-multiple", color: "#15803d", blurb: "Klondike: tap or drag the cards, draw one or three" },
  { id: "poople", name: "Poople", icon: "mdi:emoticon-poop", color: "#a16207", blurb: "Turn today's word into POOP, one letter at a time" },
  { id: "pool", name: "Pool", icon: "mdi:billiards", color: "#166534", blurb: "8-ball or 9-ball, against the wall or a friend" },
  { id: "golf", name: "Mini golf", icon: "mdi:golf", color: "#65a30d", blurb: "Nine holes with sand, water and a windmill; 1 or 2 players" },
  { id: "chess", name: "Chess", icon: "mdi:chess-knight", color: "#44403c", blurb: "Against the wall (easy, medium, hard) or a friend" },
  { id: "checkers", name: "Checkers", icon: "mdi:checkerboard", color: "#b91c1c", blurb: "Jump and crown; red or black, against the wall or a friend" },
  { id: "crib", name: "Cribbage", icon: "mdi:cards-outline", color: "#0f766e", blurb: "Peg to 121 against the wall, two walls or a friend; pick your board" },
];

const CSS = `
.gl{display:flex;gap:30px;align-items:flex-start;justify-content:center;width:100%}
.glw{position:relative;flex:none;touch-action:none}.glw canvas{display:block;border-radius:50%;cursor:grab}
.glside{display:flex;flex-direction:column;gap:12px;min-width:0;width:760px}
.glin{display:flex;gap:10px;align-items:center}.glin .rin{min-width:0;flex:1;font-size:32px;min-height:66px;padding:10px 20px;text-align:left}
.glsug{display:flex;gap:8px;flex-wrap:wrap;min-height:54px}.glsug .pill{font-size:18px;padding:12px 18px}
.gllist{display:flex;flex-direction:column;gap:6px;max-height:300px;overflow:auto;padding-right:4px}
.glrow{display:flex;align-items:center;gap:12px;font-size:20px;padding:6px 10px;border-radius:12px;background:var(--wt-card, #fff)}
.glrow.last{box-shadow:0 0 0 3px var(--wt-accent, #3b82f6) inset}.glrow i{width:26px;height:26px;border-radius:7px;flex:none;box-shadow:0 0 0 1px rgba(0,0,0,.15) inset}
.glrow b{flex:1;font-weight:700}.glflag{font-style:normal;font-size:24px;line-height:1;margin-left:6px;vertical-align:-2px;font-family:"Noto Color Emoji","Apple Color Emoji","Segoe UI Emoji",sans-serif}.glrow span{opacity:.8;font-variant-numeric:tabular-nums}
.glkey{display:flex;gap:6px;align-items:center;font-size:16px;opacity:.8}.glkey .bar{flex:1;height:14px;border-radius:7px;background:linear-gradient(90deg,hsl(0,85%,95%),hsl(0,85%,26%))}
:host{display:block}[hidden]{display:none!important}*{box-sizing:border-box;-webkit-tap-highlight-color:transparent;user-select:none;-webkit-user-select:none}
.wrap{position:relative;height:100vh;display:flex;flex-direction:column;font-family:var(--wt-font, system-ui, sans-serif);color:var(--wt-text, #1e293b)}
.top{display:flex;align-items:center;gap:14px;padding:18px 28px 10px;min-height:84px}
.top h1{margin:0;font-size:34px;font-weight:var(--wt-weight, 700);letter-spacing:-.5px}
.top .msg{font-size:20px;opacity:.8;margin-left:8px}
.acts{margin-left:auto;display:flex;gap:8px;flex-wrap:wrap}
button{all:unset;cursor:pointer;box-sizing:border-box}
.pill{padding:12px 22px;border-radius:999px;font:700 19px var(--wt-font, system-ui);background:var(--wt-column, #eef0f3)}
.pill.on{background:var(--wt-accent, #3b82f6);color:#fff}
.back{display:grid;place-items:center;width:56px;height:56px;border-radius:16px;background:var(--wt-column, #eef0f3)}
.back ha-icon{--mdc-icon-size:32px}
.stage{flex:1;min-height:0;padding:6px 28px 110px;display:flex;justify-content:center;align-items:flex-start;gap:36px;overflow:hidden}
.menu{display:grid;grid-template-columns:repeat(6,minmax(220px,1fr));gap:18px;align-content:start;padding-top:20px}
.tile{display:flex;flex-direction:column;gap:10px;padding:22px 24px;border-radius:var(--wt-radius, 22px);background:var(--wt-card, var(--ha-card-background, #fff));box-shadow:var(--wt-shadow, 0 2px 10px rgba(0,0,0,.08));min-height:176px}
.tile:active{transform:scale(.98)}
.tile .ic{display:grid;place-items:center;width:72px;height:72px;border-radius:20px;color:#fff}
.tile .ic ha-icon{--mdc-icon-size:44px}
.tile b{font-size:26px}.tile small{font-size:17px;opacity:.7;line-height:1.35}
.card{background:var(--wt-card, var(--ha-card-background, #fff));border-radius:var(--wt-radius, 22px);box-shadow:var(--wt-shadow, 0 2px 10px rgba(0,0,0,.08));padding:20px}
.col{display:flex;flex-direction:column;gap:14px;align-items:center}
/* Wordle */
.wb{display:grid;grid-template-rows:repeat(6,74px);gap:8px}
.wr{display:grid;grid-template-columns:repeat(5,74px);gap:8px}
.wt{display:grid;place-items:center;font:800 38px var(--wt-font, system-ui);border:3px solid var(--wt-track, #d1d5db);border-radius:10px;background:var(--wt-card, #fff)}
.wt.f{border-color:var(--wt-text, #64748b)}
.g{background:#6aaa64!important;border-color:#6aaa64!important;color:#fff}.y{background:#c9b458!important;border-color:#c9b458!important;color:#fff}.b{background:#787c7e!important;border-color:#787c7e!important;color:#fff}
.kb{display:flex;flex-direction:column;gap:8px;align-items:center}
.kr{display:flex;gap:7px}
.k{display:grid;place-items:center;min-width:64px;height:70px;padding:0 6px;border-radius:10px;font:700 24px var(--wt-font, system-ui);background:var(--wt-column, #e5e7eb)}
.k.w{min-width:104px;font-size:19px}
.k:active{filter:brightness(.85)}
/* Sudoku */
.sg{display:grid;grid-template-columns:repeat(9,86px);grid-template-rows:repeat(9,86px);border:4px solid var(--wt-text, #1e293b);border-radius:8px;overflow:hidden;background:var(--wt-card, #fff)}
.sc{display:grid;place-items:center;font:600 40px var(--wt-font, system-ui);border-right:1px solid var(--wt-track, #cbd5e1);border-bottom:1px solid var(--wt-track, #cbd5e1);color:var(--wt-accent, #2563eb)}
.sc.gv{color:var(--wt-text, #1e293b);font-weight:800}
.sc.c3{border-right:3px solid var(--wt-text, #1e293b)}.sc.r3{border-bottom:3px solid var(--wt-text, #1e293b)}
.sc.hl{background:color-mix(in srgb, var(--wt-accent, #3b82f6) 10%, transparent)}
.sc.same{background:color-mix(in srgb, var(--wt-accent, #3b82f6) 24%, transparent)}
.sc.sel{background:color-mix(in srgb, var(--wt-accent, #3b82f6) 40%, transparent)}
.sc.bad{color:#dc2626}
.pad{display:grid;grid-template-columns:repeat(3,110px);gap:12px}
.pad button{display:flex;flex-direction:column;align-items:center;justify-content:center;height:110px;border-radius:18px;background:var(--wt-column, #eef0f3);font:700 42px var(--wt-font, system-ui)}
.pad button small{font-size:14px;opacity:.6;font-weight:600}
.pad button.dim{opacity:.3}
.pad .er{grid-column:1/-1;height:74px;font-size:22px;flex-direction:row;gap:8px}
.info{font-size:19px;opacity:.75;text-align:center;max-width:360px;line-height:1.4}
.big{font-size:30px;font-weight:800;text-align:center}
/* Tic-tac-toe */
.tg{display:grid;grid-template-columns:repeat(3,230px);grid-template-rows:repeat(3,230px);gap:12px}
.tc{display:grid;place-items:center;border-radius:24px;background:var(--wt-card, #fff);box-shadow:var(--wt-shadow, 0 2px 10px rgba(0,0,0,.08));font:800 150px var(--wt-font, system-ui);line-height:1}
.tc.X{color:#ef4444}.tc.O{color:#3b82f6}.tc.win{background:color-mix(in srgb, #22c55e 30%, var(--wt-card, #fff))}
.score{display:flex;gap:16px}.score div{text-align:center;padding:14px 22px;border-radius:18px;background:var(--wt-column, #eef0f3);min-width:120px}
.score b{display:block;font-size:36px}.score small{font-size:16px;opacity:.7}
/* Crossword */
.cg{display:grid;gap:0}
.cc{position:relative;display:grid;place-items:center;font-weight:800;text-transform:uppercase;background:var(--wt-card, #fff);border:1px solid var(--wt-text, #1e293b);margin:-1px 0 0 -1px}
.cc.x{background:transparent;border-color:transparent}
.cc i{position:absolute;left:3px;top:1px;font:700 12px var(--wt-font, system-ui);font-style:normal;opacity:.75}
.cc.w{background:color-mix(in srgb, var(--wt-accent, #3b82f6) 22%, var(--wt-card, #fff))}
.cc.sel{background:color-mix(in srgb, #facc15 70%, var(--wt-card, #fff))}
.cc.bad{color:#dc2626}.cc.ok{color:#16a34a}
.clue{font-size:22px;font-weight:700;padding:14px 18px;border-radius:16px;background:color-mix(in srgb, var(--wt-accent, #3b82f6) 18%, transparent);width:640px;min-height:60px}
.cl{display:grid;grid-template-columns:1fr 1fr;gap:18px;width:640px;max-height:300px;overflow-y:auto}
.cl h3{margin:0 0 6px;font-size:18px;text-transform:uppercase;letter-spacing:1px;opacity:.6}
.cl button{display:block;font-size:16px;padding:5px 8px;border-radius:8px;line-height:1.3}
.cl button.on{background:color-mix(in srgb, var(--wt-accent, #3b82f6) 22%, transparent)}
.cl button.done{opacity:.45;text-decoration:line-through}
.kb.s .k{min-width:56px;height:62px;font-size:22px}.kb.s .k.w{min-width:90px}
/* Word finder */
.fg{display:grid;touch-action:none;background:var(--wt-card, #fff);border-radius:18px;padding:10px;box-shadow:var(--wt-shadow, 0 2px 10px rgba(0,0,0,.08))}
.fc{display:grid;place-items:center;font:800 32px var(--wt-font, system-ui);border-radius:50%}
.fc.drag{background:color-mix(in srgb, #facc15 75%, transparent)}
.fl{display:grid;grid-template-columns:1fr 1fr;gap:8px 22px;font-size:22px;font-weight:700}
.fl span.done{text-decoration:line-through;opacity:.4}
.themes{display:flex;flex-wrap:wrap;gap:8px;max-width:440px}
.themes .pill{padding:10px 16px;font-size:17px}
.rf{width:min(1100px,100%)}
.rq{font-size:44px;font-weight:800;text-align:center;line-height:1.15}
.rbar{width:720px;height:12px;border-radius:6px;background:var(--wt-track, #e5e7eb);overflow:hidden}.rbar span{display:block;height:100%;width:100%;background:var(--wt-accent, #3b82f6);transition:width .25s linear}
.rin{min-width:620px;text-align:center;font:800 40px var(--wt-font, system-ui);padding:14px 24px;border-radius:16px;background:var(--wt-card, #fff);min-height:76px;letter-spacing:1px}
.rin em{font-weight:500;opacity:.4;font-style:normal;letter-spacing:0}
.rmsg{min-height:26px;font-size:20px;color:#f97316}
.k.sp{min-width:420px;font-size:19px}
.rall{display:grid;grid-template-columns:repeat(4,1fr) minmax(140px,.6fr);gap:16px;width:100%;max-height:520px;overflow-y:auto}
.rall h3{margin:0 0 8px;font-size:17px;text-transform:uppercase;letter-spacing:1px;opacity:.6}
.rall span{display:inline-block;margin:0 6px 6px 0;padding:6px 10px;border-radius:10px;background:var(--wt-column, #eef0f3);font-size:16px}
.rall span.me{background:#22c55e;color:#fff;font-weight:700}
.rsum{display:flex;flex-direction:column;gap:8px;width:820px}.rsum div{display:flex;justify-content:space-between;gap:20px;font-size:20px;padding:10px 16px;border-radius:12px;background:var(--wt-card, #fff)}
.k.mic{min-width:90px;background:color-mix(in srgb, var(--wt-accent, #3b82f6) 30%, var(--wt-column, #e5e7eb))}.k.mic ha-icon{--mdc-icon-size:30px}
.k.mic.on{background:#ef4444;color:#fff;animation:pulse 1s infinite}@keyframes pulse{50%{filter:brightness(1.3)}}
.hint{align-self:center;font-size:17px;opacity:.6;margin-left:10px}
.mboard{display:flex;flex-direction:column;gap:6px}
.mrow{display:flex;align-items:center;gap:10px;padding:5px 12px;border-radius:14px}.mrow.cur{background:var(--wt-column, #eef0f3)}
.mrow b{width:26px;opacity:.5;font-size:16px}
.mp{display:grid;place-items:center;width:52px;height:52px;border-radius:50%;background:var(--wt-card, #fff);box-shadow:inset 0 2px 6px rgba(0,0,0,.35);color:var(--wt-text);font-size:22px}
.mp.e{background:var(--wt-track, #d1d5db);opacity:.55}.mp.big{width:86px;height:86px;box-shadow:0 3px 10px rgba(0,0,0,.25)}
.mpad{display:grid;grid-template-columns:repeat(3,86px);gap:16px}
.mpad.m8{grid-template-columns:repeat(4,80px)}.mpad.m8 .mp.big{width:80px;height:80px}
.mboard.m5{gap:3px}.mboard.m5 .mrow{padding:3px 12px}.mboard.m5 .mp{width:46px;height:46px}.mboard.m5 .mfb{grid-template-columns:repeat(3,16px)}.mboard.m5 .mfb i{width:16px;height:16px}
.mfb{display:grid;grid-template-columns:repeat(2,18px);gap:4px;margin-left:10px}.mfb i{width:18px;height:18px;border-radius:50%;background:var(--wt-track, #d1d5db);opacity:.4}
.mfb i.b{background:#fff;opacity:1;box-shadow:0 0 0 2px #111 inset}.mfb i.w{background:transparent;opacity:1;box-shadow:0 0 0 3px #e5e7eb inset}
.bg{display:grid;gap:3px;padding:8px;border-radius:14px;background:#0c4a6e}
.bc{border-radius:5px;background:#0369a1;display:grid;place-items:center;font-weight:800;color:#fff}
.bc.aim:active{background:#facc15}.bc.ship{background:#94a3b8}.bc.miss{background:#075985;color:#bae6fd}.bc.hit{background:#f97316}.bc.sunk{background:#b91c1c}
.bc.sel{background:#facc15;box-shadow:0 0 0 3px #fff inset}.bc.bad{background:#dc2626!important;box-shadow:0 0 0 3px #fecaca inset}
.bplace{max-width:420px;align-items:stretch}.bchips{display:flex;flex-direction:column;gap:10px}.bchips .pill{text-align:left}
.bh{font-size:22px;font-weight:800}.bcover{padding-top:120px}
.big.krill,.rall .krill h3{color:#0ea5e9}.rall .krill span{background:#0ea5e9;color:#fff}
.hsgrid{display:flex;gap:28px;flex-wrap:wrap;justify-content:center}.hs{min-width:520px}.hs h3{margin:0 0 10px;font-size:22px}
.hs table{width:100%;border-collapse:collapse;font-size:19px}.hs td{padding:8px 12px;border-bottom:1px solid var(--wt-track, #e5e7eb)}
.hs td:first-child{width:36px;opacity:.6;font-weight:800}.hs td.n{font-weight:800;white-space:nowrap}.hs td.d{opacity:.6;font-size:16px}
.hs tr.me td{background:color-mix(in srgb, #facc15 30%, transparent)}.hsname .kr .pill{margin:0 4px}
.side{display:flex;flex-direction:column;gap:18px;width:440px}
/* Checkers */
.ckb .sq.d{background:#2f6b45}.ckb .sq.l{background:#f1e6c8}.ckb .sq.last.d{background:#4f8f5a}.ckb .sq.tg::after{background:rgba(255,255,255,.45)}
.ck{width:80px;height:80px;border-radius:50%;display:grid;place-items:center;font:46px/1 "DejaVu Sans",serif;color:#facc15;pointer-events:none;box-shadow:0 4px 6px rgba(0,0,0,.4),inset 0 -5px 0 rgba(0,0,0,.25),inset 0 0 0 8px rgba(255,255,255,.1)}
.ck.kb{background:radial-gradient(circle at 40% 35%,#555,#141414)}.ck.kr{background:radial-gradient(circle at 40% 35%,#f05252,#991b1b)}
.ckb .sq.must .ck{box-shadow:0 0 0 5px #facc15,0 4px 6px rgba(0,0,0,.4)}
/* Cribbage */
.crw{display:flex;flex-direction:column;gap:8px;min-width:0}.crlbl{font:700 18px system-ui;opacity:.7;margin-bottom:6px}
.crrow{display:flex;gap:14px;align-items:center}.scd.crc{position:relative;flex:none}.scd.crc.sm{width:58px;height:80px;border-width:4px}.crtop .crrow{gap:8px;min-height:80px}
.crmid{display:flex;gap:40px;align-items:flex-start;min-height:250px}.crdeck{display:flex;flex-direction:column;align-items:center;width:170px;gap:4px}.crdeck small{opacity:.6}
.crpile{flex:1}.crrow.pile{gap:0;min-height:184px}.crrow.pile .scd.crc{margin-right:-62px}.crrow.pile.old{opacity:.35}.scd.crcount{font:800 52px/1.1 system-ui;margin-top:4px}
.crslot{width:132px;height:184px;border:3px dashed rgba(0,0,0,.18);border-radius:12px}.crhand .scd.crc{cursor:pointer;transition:transform .15s}
.scd.crc.pick{transform:translateY(-16px);box-shadow:0 0 0 4px var(--wt-accent, #2563eb),0 8px 18px rgba(0,0,0,.3)}.scd.crc.dim{opacity:.45}.crhand .crrow{min-height:200px;padding-top:16px}
.crreveal{margin-left:22px;font-size:22px;padding:16px 26px}.crshow{display:flex;flex-direction:column;gap:10px;min-height:250px}.crgap{width:24px}
.scd.crc.st{box-shadow:0 0 0 4px #f59e0b,0 1px 4px rgba(0,0,0,.3)}.crsc{display:grid;width:460px;gap:4px;font:21px system-ui;padding:12px 18px;border-radius:16px;background:var(--wt-card, #fff)}
.crsc div{display:flex;justify-content:space-between}.crsc .tot{font-weight:800;border-top:1px solid var(--wt-track, #e5e7eb);padding-top:4px}.crside{width:380px;gap:12px}.crpts{float:right;font-size:26px}
.crcol{flex:1;display:flex;flex-direction:column;gap:10px;min-width:0;max-width:1400px}.crboard{width:100%;max-width:1120px;height:auto;display:block}
.crpeg{transition:transform .8s ease;}.still .crpeg{transition:none}.crpeg{filter:drop-shadow(0 2px 2px rgba(0,0,0,.45))}.crpeg.b{opacity:.6}.crlab text{font:600 12px system-ui;fill:#fde9c4;text-anchor:middle;opacity:.8}
.crsk{font:700 13px system-ui;fill:#fde68a;text-anchor:middle}.crdot{display:inline-block;width:16px;height:16px;border-radius:50%;margin-right:8px;vertical-align:-1px;border:2px solid #fff;box-shadow:0 1px 3px rgba(0,0,0,.4)}
.crdot.p0{background:#2563eb}.crdot.p1{background:#dc2626}.crdot.p2{background:#16a34a}.crlbl .crdot{width:12px;height:12px;margin-right:6px}
.crtop{display:flex;gap:40px}.crboard{max-height:250px}.crn.sk{font-weight:800;font-size:14px}.crn.st{font-size:12px;letter-spacing:1px;font-weight:700}
.crlog{font:17px/1.5 system-ui;max-height:360px;overflow:auto;background:var(--wt-card, #fff);border-radius:16px;padding:10px 14px}.crlog div:first-child{font-weight:700}
/* Chess */
.chw{flex:none;position:relative}.chb{position:relative;display:grid;grid-template-columns:repeat(8,102px);grid-template-rows:repeat(8,102px);border:7px solid #5b3a1e;border-radius:12px;overflow:hidden;box-shadow:0 6px 24px rgba(0,0,0,.25)}
.sq{position:relative;display:grid;place-items:center}.sq.l{background:#eedcb3}.sq.d{background:#b58863}.sq.last.l{background:#f1e28a}.sq.last.d{background:#cdb04c}
.sq.sel{box-shadow:inset 0 0 0 6px #2563eb}.sq.chk{background-image:radial-gradient(circle,#ff3b3b 0,rgba(255,59,59,.55) 45%,transparent 72%)}
.sq.tg::after{content:"";position:absolute;width:30px;height:30px;border-radius:50%;background:rgba(20,20,20,.28)}.sq.tgc::after{content:"";position:absolute;inset:7px;border-radius:50%;border:7px solid rgba(20,20,20,.28)}
.pc{font:82px/1 "DejaVu Sans","Noto Sans Symbols 2","Segoe UI Symbol",serif;user-select:none;pointer-events:none}.pc.cw{color:#fff;-webkit-text-stroke:2px #1f1f1f;text-shadow:0 3px 5px rgba(0,0,0,.35)}.pc.cb{color:#1c1c1c;text-shadow:0 2px 4px rgba(0,0,0,.35)}
.crd{position:absolute;font:700 15px system-ui;font-style:normal;opacity:.55;pointer-events:none}.crd.r{left:5px;top:3px}.crd.f{right:6px;bottom:2px}
.chpromo{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;gap:18px;background:rgba(0,0,0,.5);z-index:2}.chpromo button{width:130px;height:130px;border-radius:22px;border:0;background:#eedcb3;cursor:pointer}.chpromo .pc{font-size:96px}
.chside{gap:12px}.chmoves{flex:1;min-height:200px;max-height:420px;overflow:auto;padding:10px 14px;border-radius:16px;background:var(--wt-card, #fff);font:19px/1.55 system-ui}
.chmoves div{display:grid;grid-template-columns:44px 1fr 1fr}.chmoves i{opacity:.5;font-style:normal}.chtook{font:30px/1.1 "DejaVu Sans",serif;letter-spacing:-4px;min-height:34px;margin-top:4px}.chtook.cw{color:#fff;-webkit-text-stroke:1px #333}.chtook.cb{color:#1c1c1c}
/* Pool + Mini golf */
.cvw{flex:none}.cvw canvas{display:block;width:min(1390px,calc(100vw - 470px));height:auto;border-radius:18px;touch-action:none;box-shadow:0 6px 24px rgba(0,0,0,.25)}
.gside{width:360px;gap:12px}.prow{padding:12px 16px;border-radius:16px;background:var(--wt-card, #fff);box-shadow:var(--wt-shadow, 0 2px 10px rgba(0,0,0,.08))}
.prow.on{box-shadow:0 0 0 3px var(--wt-accent, #3b82f6) inset}.prow b{font-size:22px;display:block}.prow small{font-size:16px;opacity:.7}
.pdots{display:flex;flex-wrap:wrap;gap:5px;margin-top:8px;min-height:30px}.pdot{display:grid;place-items:center;width:30px;height:30px;border-radius:50%;background:var(--c);color:#111;font:800 12px system-ui;font-style:normal;box-shadow:inset 0 0 0 7px var(--c),inset 0 0 0 30px #fff}
.pdot.st{background:#fff;box-shadow:inset 0 7px 0 #fff,inset 0 -7px 0 #fff,inset 0 0 0 30px var(--c)}.pnote{text-align:left;min-height:52px;max-width:none}
.gcard{border-collapse:collapse;font-size:15px;width:100%}.gcard th,.gcard td{padding:5px 3px;text-align:center;border-bottom:1px solid var(--wt-track, #e5e7eb)}.gcard td:first-child{text-align:left;font-weight:700}
.gcard td.cur{background:color-mix(in srgb, var(--wt-accent, #3b82f6) 18%, transparent)}.gcard tr.me td:first-child{color:var(--wt-accent, #3b82f6)}
/* Hangman */
.hg{display:flex;gap:40px;align-items:center}
.hgw{display:flex;gap:10px;flex-wrap:wrap;justify-content:center;max-width:900px}
.hgl{display:grid;place-items:center;width:62px;height:76px;border-bottom:5px solid var(--wt-text, #1e293b);font:800 46px var(--wt-font, system-ui)}.hgl.miss{color:#dc2626}
.hgcat{font-size:22px;padding:10px 18px;border-radius:14px;background:color-mix(in srgb, var(--wt-accent, #3b82f6) 16%, transparent);max-width:900px;text-align:center}.hgcat.dim{background:none;opacity:.6}
.hglives{font-size:28px;letter-spacing:4px;font-family:"Noto Color Emoji","Apple Color Emoji",sans-serif;min-height:36px}
/* Poople */
.pp{display:flex;gap:50px;align-items:flex-start}.pp>.col:last-child{max-width:820px;padding-top:30px}
.ppl{display:flex;flex-direction:column;gap:8px;align-items:center}.ppinfo{font-size:22px}
.wr.pl{grid-template-columns:repeat(4,74px)}.wr.pl .wt{height:74px}
.wr.pl .wt.pm{background:#a16207;border-color:#a16207;color:#fff}.wr.pl .wt.chg{box-shadow:0 0 0 4px var(--wt-accent, #3b82f6)}.wr.pl.cur .wt{border-style:dashed}.wr.pl.goal .wt{opacity:.45;border-style:dotted}
.ppgo{font-size:22px;opacity:.4;line-height:1}
/* Solitaire */
.sol{position:relative;flex:none;touch-action:none}.solside{width:300px;padding-top:240px}
.sslot{position:absolute;width:132px;height:184px;border-radius:12px;border:3px dashed color-mix(in srgb, var(--wt-text, #1e293b) 25%, transparent);display:grid;place-items:center;font-size:54px;opacity:.7}
.sslot .r,.sc1.r{color:#dc2626}
.scd{position:absolute;width:132px;height:184px;border-radius:12px;box-shadow:0 1px 4px rgba(0,0,0,.3);font-family:system-ui,"DejaVu Sans",sans-serif}
.scd.up{background:#fff;color:#111}.scd.dn{background:repeating-linear-gradient(45deg,var(--wt-accent, #2563eb) 0 8px,color-mix(in srgb, var(--wt-accent, #2563eb) 75%, #fff) 8px 16px);border:5px solid #fff}
.scd.drag{box-shadow:0 10px 26px rgba(0,0,0,.4)}.scd.nope{animation:nope .3s}@keyframes nope{25%{margin-left:-8px}75%{margin-left:8px}}
.scnt{position:absolute;right:6px;bottom:4px;font:800 18px system-ui;color:#fff;text-shadow:0 1px 2px #000}
.sc1{position:relative;width:100%;height:100%;color:#111}.sc1 b{position:absolute;left:8px;top:4px;font:800 28px/1 system-ui,"DejaVu Sans",sans-serif;text-align:center}
.sc1 b.br{left:auto;top:auto;right:8px;bottom:4px;transform:rotate(180deg)}.sc1 i{position:absolute;inset:0;display:grid;place-items:center;font-style:normal;font-size:64px;padding-top:20px}
`;

/* ───────── Wordle ───────── */
class Wordle {
  constructor(card) {
    this.card = card;
    const s = store.get("wordle", null);
    if (s && s.day === today()) Object.assign(this, s);
    else Object.assign(this, { day: today(), answer: WORDS[dayNo() % WORDS.length], rows: [], cur: "", done: false, practice: false });
  }
  save() { const { day, answer, rows, cur, done, practice, two, setting } = this; store.set("wordle", { day, answer, rows, cur, done, practice, two, setting }); }
  acts() { return [{ id: "new", label: "New word", on: !this.two && this.practice }, { id: "two", label: "2 players", on: !!this.two }]; }
  act(id) {
    if (id === "two") { Object.assign(this, { two: true, setting: true, answer: "", rows: [], cur: "", done: false, practice: true }); loadDict(); }   // player 1 picks a real word
    else { let a; do a = WORDS[rnd(WORDS.length)]; while (a === this.answer); Object.assign(this, { two: false, setting: false, answer: a, rows: [], cur: "", done: false, practice: true }); }
    this.save(); this.card.acts(); this.draw();
  }
  score(g) {
    const a = this.answer.split(""), r = Array(5).fill("b");
    [...g].forEach((ch, i) => { if (ch === a[i]) { r[i] = "g"; a[i] = null; } });
    [...g].forEach((ch, i) => { if (r[i] !== "g") { const j = a.indexOf(ch); if (j >= 0) { r[i] = "y"; a[j] = null; } } });
    return r;
  }
  draw() {
    if (this.setting) {
      const row = (s) => `<div class="kr">${[...s].map((k) => k === "<" ? `<button class="k w" data-k="BACK">⌫</button>` : k === ">" ? `<button class="k w" data-k="ENTER">Enter</button>` : `<button class="k" data-k="${k}">${k}</button>`).join("")}</div>`;
      this.card.stage(`<div class="col"><div class="big">Player 1: type a secret word</div><div class="info">Player 2, look away! The letters stay hidden. It has to be a real word.</div>
        <div class="wr">${[0, 1, 2, 3, 4].map((i) => `<div class="wt ${this.cur[i] ? "f" : ""}">${this.cur[i] ? "●" : ""}</div>`).join("")}</div>
        <div class="kb">${row("QWERTYUIOP")}${row("ASDFGHJKL")}${row(">ZXCVBNM<")}</div></div>`);
      this.card.msg("2 players");
      return;
    }
    const keys = {};
    const rank = { b: 1, y: 2, g: 3 };
    for (const g of this.rows) this.score(g).forEach((s, i) => { if (rank[s] > (rank[keys[g[i]]] || 0)) keys[g[i]] = s; });
    let board = "";
    for (let r = 0; r < 6; r++) {
      const g = this.rows[r], live = r === this.rows.length && !this.done ? this.cur : "", sc = g ? this.score(g) : null;
      board += `<div class="wr">${[0, 1, 2, 3, 4].map((i) => { const ch = g ? g[i] : live[i] || ""; return `<div class="wt ${sc ? sc[i] : ch ? "f" : ""}">${ch}</div>`; }).join("")}</div>`;
    }
    const row = (s) => `<div class="kr">${[...s].map((k) => k === "<" ? `<button class="k w" data-k="BACK">⌫</button>` : k === ">" ? `<button class="k w" data-k="ENTER">Enter</button>` : `<button class="k ${keys[k] || ""}" data-k="${k}">${k}</button>`).join("")}</div>`;
    this.card.stage(`<div class="col"><div class="wb">${board}</div><div class="kb">${row("QWERTYUIOP")}${row("ASDFGHJKL")}${row(">ZXCVBNM<")}${this.done ? "" : `<div class="kr"><button class="k mic" data-k="MIC"><ha-icon icon="mdi:microphone"></ha-icon></button><span class="hint">or say the word</span></div>`}</div></div>`);
    const st = store.get("wordle-stats", { played: 0, won: 0, streak: 0 });
    if (this.two) this.card.msg(this.done ? (this.rows.at(-1) === this.answer ? `🎉 Player 2 got it in ${this.rows.length}!` : `Player 1 wins! The word was ${this.answer}`) : "2 players · Player 2, guess the word");
    else this.card.msg(this.done ? (this.rows.at(-1) === this.answer ? `🎉 Got it in ${this.rows.length}!` : `The word was ${this.answer}`) + (this.practice ? "" : ` · won ${st.won} of ${st.played}, streak ${st.streak}`) : this.practice ? "Practice word" : "Today's word");
  }
  key(k) {
    if (this.setting) {
      if (k === "BACK") this.cur = this.cur.slice(0, -1);
      else if (k === "ENTER") {
        if (this.cur.length < 5) { this.card.msg("Five letters, please"); return; }
        loadDict().then(() => {
          if (!this.setting) return;
          if (!isWord(this.cur)) { this.card.msg("That word isn't in the dictionary. Try a common word."); this.cur = ""; this.draw(); this.card.msg("That word isn't in the dictionary. Try a common word."); return; }
          Object.assign(this, { answer: this.cur, cur: "", setting: false }); this.save(); this.draw();
        });
        return;
      }
      else if (/^[A-Z]$/.test(k) && this.cur.length < 5) this.cur += k;
      this.save(); this.draw(); return;
    }
    if (this.done) return;
    if (k === "BACK") this.cur = this.cur.slice(0, -1);
    else if (k === "ENTER") {
      if (this.cur.length < 5) { this.card.msg("Five letters, please"); return; }
      this.rows.push(this.cur); this.cur = "";
      if (this.rows.at(-1) === this.answer || this.rows.length === 6) {
        this.done = true;
        if (!this.practice) {
          const st = store.get("wordle-stats", { played: 0, won: 0, streak: 0 }), won = this.rows.at(-1) === this.answer;
          store.set("wordle-stats", { played: st.played + 1, won: st.won + (won ? 1 : 0), streak: won ? st.streak + 1 : 0 });
        }
      }
    } else if (/^[A-Z]$/.test(k) && this.cur.length < 5) this.cur += k;
    this.save(); this.draw();
  }
  click(e) { const b = e.target.closest("[data-k]"); if (!b) return; if (b.dataset.k === "MIC") return this.card.listen((t) => this.voice(t)); this.key(b.dataset.k); }
  voice(text) {   // "pizza", or spelled "p i z z a"
    if (this.done || this.setting) return;
    const letters = text.toUpperCase().replace(/[^A-Z ]/g, "").trim(), spelled = letters.split(/\s+/).every((x) => x.length === 1) ? letters.replace(/\s+/g, "") : "";
    const w = spelled.length === 5 ? spelled : letters.split(/\s+/).find((x) => x.length === 5);
    if (!w) { this.card.msg(`Heard "${text}", which isn't a five-letter word`); return; }
    this.cur = w; this.key("ENTER");
  }
}

/* ───────── Sudoku ───────── */
const okAt = (g, i, v) => {
  const r = Math.floor(i / 9), c = i % 9, br = r - (r % 3), bc = c - (c % 3);
  for (let k = 0; k < 9; k++) if (g[r * 9 + k] === v || g[k * 9 + c] === v || g[(br + Math.floor(k / 3)) * 9 + bc + (k % 3)] === v) return false;
  return true;
};
function fillGrid(g) {
  const i = g.indexOf(0); if (i < 0) return true;
  for (const v of shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9])) if (okAt(g, i, v)) { g[i] = v; if (fillGrid(g)) return true; g[i] = 0; }
  return false;
}
function countSolutions(g, lim) {
  let best = -1, bestN = 10;
  for (let i = 0; i < 81; i++) if (!g[i]) {
    let n = 0; for (let v = 1; v <= 9; v++) if (okAt(g, i, v)) n++;
    if (n === 0) return 0;
    if (n < bestN) { bestN = n; best = i; }
  }
  if (best < 0) return 1;
  let t = 0;
  for (let v = 1; v <= 9 && t < lim; v++) if (okAt(g, best, v)) { g[best] = v; t += countSolutions(g, lim - t); g[best] = 0; }
  return t;
}
class Sudoku {
  constructor(card) { this.card = card; const s = store.get("sudoku", null); if (s?.sol) Object.assign(this, s); else this.fresh("easy"); }
  fresh(level) {
    const sol = Array(81).fill(0); fillGrid(sol);
    const g = [...sol], want = { easy: 38, medium: 47, hard: 54 }[level]; let gone = 0;
    for (const i of shuffle([...Array(81).keys()])) {
      if (gone >= want) break;
      const v = g[i]; g[i] = 0;
      if (countSolutions([...g], 2) === 1) gone++; else g[i] = v;
    }
    Object.assign(this, { level, sol, given: g.map((v) => v > 0), vals: g, sel: -1, done: false });
    this.save();
  }
  save() { const { level, sol, given, vals, sel, done } = this; store.set("sudoku", { level, sol, given, vals, sel, done }); }
  acts() { return ["easy", "medium", "hard"].map((l) => ({ id: l, label: `New ${l}`, on: l === this.level })); }
  act(id) { this.card.msg("Making a puzzle…"); setTimeout(() => { this.fresh(id); this.card.acts(); this.draw(); }, 30); }
  draw() {
    const s = this.sel, sv = s >= 0 ? this.vals[s] : 0, rs = Math.floor(s / 9), cs = s % 9;
    let cells = "";
    for (let i = 0; i < 81; i++) {
      const r = Math.floor(i / 9), c = i % 9, v = this.vals[i];
      const cls = ["sc", this.given[i] ? "gv" : "", c % 3 === 2 && c < 8 ? "c3" : "", r % 3 === 2 && r < 8 ? "r3" : "",
        i === s ? "sel" : sv && v === sv ? "same" : s >= 0 && (r === rs || c === cs || (Math.floor(r / 3) === Math.floor(rs / 3) && Math.floor(c / 3) === Math.floor(cs / 3))) ? "hl" : "",
        v && !this.given[i] && v !== this.sol[i] ? "bad" : ""].join(" ");
      cells += `<button class="${cls}" data-i="${i}">${v || ""}</button>`;
    }
    const left = (n) => 9 - this.vals.filter((v, i) => v === n && v === this.sol[i]).length;
    const pad = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button data-n="${n}" class="${left(n) ? "" : "dim"}">${n}<small>${left(n) ? `${left(n)} left` : "done"}</small></button>`).join("");
    this.card.stage(`<div class="sg">${cells}</div><div class="col"><div class="pad">${pad}<button class="er" data-n="0"><ha-icon icon="mdi:eraser"></ha-icon>Erase</button></div>
      <div class="info">Tap a square, then a number. Wrong numbers turn red.</div></div>`);
    this.card.msg(this.done ? "🎉 Solved!" : `${this.level[0].toUpperCase() + this.level.slice(1)} · ${this.vals.filter((v) => !v).length} squares to go`);
  }
  click(e) {
    const c = e.target.closest("[data-i]"), n = e.target.closest("[data-n]");
    if (c) { this.sel = +c.dataset.i; this.save(); this.draw(); }
    else if (n && this.sel >= 0 && !this.given[this.sel] && !this.done) this.put(+n.dataset.n);
  }
  put(v) {
    this.vals[this.sel] = v;
    if (this.vals.every((x, i) => x === this.sol[i])) this.done = true;
    this.save(); this.draw();
  }
  key(k) { if (/^[1-9]$/.test(k) && this.sel >= 0 && !this.given[this.sel] && !this.done) this.put(+k); else if (k === "BACK" && this.sel >= 0 && !this.given[this.sel]) this.put(0); }
}

/* ───────── Tic-tac-toe ───────── */
const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
const winner = (b) => { for (const l of LINES) if (b[l[0]] && b[l[0]] === b[l[1]] && b[l[0]] === b[l[2]]) return { p: b[l[0]], l }; return b.every(Boolean) ? { p: "draw", l: [] } : null; };
function minimax(b, me, turn) {
  const w = winner(b); if (w) return { s: w.p === "draw" ? 0 : w.p === me ? 10 : -10 };
  let best = { s: turn === me ? -99 : 99, i: -1 };
  b.forEach((v, i) => {
    if (v) return; b[i] = turn; const r = minimax(b, me, turn === "X" ? "O" : "X"); b[i] = "";
    const s = r.s - Math.sign(r.s) * 0.1;
    if (turn === me ? s > best.s : s < best.s) best = { s, i };
  });
  return best;
}
class TicTacToe {
  constructor(card) { this.card = card; Object.assign(this, store.get("ttt", { mode: "cpu", score: { X: 0, O: 0, draw: 0 }, round: 0 })); this.newRound(false); }
  save() { store.set("ttt", { mode: this.mode, score: this.score, round: this.round }); }
  newRound(next = true) {   // starts take turns: X, then O, then X...
    if (next) this.round++;
    this.b = Array(9).fill(""); this.turn = this.round % 2 ? "O" : "X"; this.over = null; this.save();
    if (this.mode === "cpu" && this.turn === "O") setTimeout(() => this.cpu(), 500);
  }
  acts() { return [{ id: "cpu", label: "vs Wall", on: this.mode === "cpu" }, { id: "two", label: "2 players", on: this.mode === "two" }, { id: "again", label: "New round" }]; }
  act(id) { if (id !== "again") { this.mode = id; this.score = { X: 0, O: 0, draw: 0 }; this.round = 0; this.card.acts(); } this.newRound(id === "again"); this.draw(); }
  cpu() {
    if (this.over || this.turn !== "O" || this.mode !== "cpu") return;
    const free = this.b.map((v, i) => (v ? -1 : i)).filter((i) => i >= 0);
    const i = Math.random() < 0.25 ? free[rnd(free.length)] : this.b.every((v) => !v) ? 4 : minimax([...this.b], this.turn, this.turn).i;   // beatable now and then
    this.move(i);
  }
  move(i) {
    if (this.over || this.b[i]) return;
    this.b[i] = this.turn; this.turn = this.turn === "X" ? "O" : "X";
    const w = winner(this.b);
    if (w) { this.over = w; this.score[w.p]++; this.save(); }
    this.draw();
    if (!w && this.mode === "cpu" && this.turn === "O") setTimeout(() => this.cpu(), 450);
  }
  draw() {
    const w = this.over, cpu = this.mode === "cpu";
    this.card.stage(`<div class="tg">${this.b.map((v, i) => `<button class="tc ${v} ${w?.l.includes(i) ? "win" : ""}" data-i="${i}">${v}</button>`).join("")}</div>
      <div class="col"><div class="score"><div><b style="color:#ef4444">${this.score.X}</b><small>${cpu ? "You (X)" : "X"}</small></div><div><b>${this.score.draw}</b><small>Ties</small></div><div><b style="color:#3b82f6">${this.score.O}</b><small>${cpu ? "Wall (O)" : "O"}</small></div></div>
      ${w ? `<button class="pill on" data-again="1">Play again</button>` : ""}</div>`);
    this.card.msg(w ? (w.p === "draw" ? "It's a tie" : cpu ? (w.p === "X" ? "🎉 You win!" : "The wall wins") : `🎉 ${w.p} wins!`) : cpu ? (this.turn === "X" ? "Your turn" : "Wall is thinking…") : `${this.turn}'s turn`);
  }
  click(e) {
    if (e.target.closest("[data-again]")) { this.newRound(); this.draw(); return; }
    const c = e.target.closest("[data-i]"); if (!c) return;
    if (this.mode === "cpu" && this.turn !== "X") return;
    this.move(+c.dataset.i);
  }
}

/* ───────── Crossword ───────── */
function buildCrossword() {
  for (let attempt = 0; attempt < 30; attempt++) {
    const N = 15, G = Array.from({ length: N }, () => Array(N).fill(""));
    const cand = shuffle(CLUES).slice(0, 70).sort((a, b) => b[0].length - a[0].length);
    const placed = [];
    const fits = (w, r, c, dr, dc) => {
      if (r < 0 || c < 0 || r + dr * (w.length - 1) >= N || c + dc * (w.length - 1) >= N) return -1;
      if (G[r - dr]?.[c - dc] || G[r + dr * w.length]?.[c + dc * w.length]) return -1;
      let x = 0;
      for (let k = 0; k < w.length; k++) {
        const rr = r + dr * k, cc = c + dc * k, ch = G[rr][cc];
        if (ch) { if (ch !== w[k]) return -1; x++; }
        else if (G[rr + dc]?.[cc + dr] || G[rr - dc]?.[cc - dr]) return -1;
      }
      return x === w.length ? -1 : x;
    };
    const put = (w, clue, r, c, dr, dc) => { for (let k = 0; k < w.length; k++) G[r + dr * k][c + dc * k] = w[k]; placed.push({ w, clue, r, c, d: dr ? "down" : "across" }); };
    const [w0, c0] = cand[0]; put(w0, c0, 7, Math.floor((N - w0.length) / 2), 0, 1);
    for (const [w, clue] of cand.slice(1)) {
      if (placed.length >= 10) break;
      if (placed.some((p) => p.w === w)) continue;
      let best = null;
      for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
        if (!G[r][c]) continue;
        for (let k = 0; k < w.length; k++) if (w[k] === G[r][c]) for (const [dr, dc] of [[0, 1], [1, 0]]) {
          const x = fits(w, r - dr * k, c - dc * k, dr, dc);
          if (x > 0 && (!best || x > best.x || (x === best.x && Math.random() < 0.3))) best = { x, r: r - dr * k, c: c - dc * k, dr, dc };
        }
      }
      if (best) put(w, clue, best.r, best.c, best.dr, best.dc);
    }
    if (placed.length < 7) continue;
    const rows = placed.flatMap((p) => p.d === "down" ? [p.r, p.r + p.w.length - 1] : [p.r]), cols = placed.flatMap((p) => p.d === "across" ? [p.c, p.c + p.w.length - 1] : [p.c]);
    const r0 = Math.min(...rows), c0_ = Math.min(...cols), H = Math.max(...rows) - r0 + 1, W = Math.max(...cols) - c0_ + 1;
    if (H > 12 || W > 13) continue;
    placed.forEach((p) => { p.r -= r0; p.c -= c0_; });
    const starts = [...new Set(placed.map((p) => p.r * 100 + p.c))].sort((a, b) => a - b);
    placed.forEach((p) => { p.n = starts.indexOf(p.r * 100 + p.c) + 1; });
    placed.sort((a, b) => a.n - b.n);
    return { H, W, words: placed };
  }
  return null;
}
class Crossword {
  constructor(card) { this.card = card; const s = store.get("cross", null); if (s?.words) Object.assign(this, s); else this.fresh(); }
  fresh() { let x = null; while (!x) x = buildCrossword(); Object.assign(this, x, { fill: {}, cur: 0, pos: 0, checked: false, done: false }); this.save(); }
  save() { const { H, W, words, fill, cur, pos, checked, done } = this; store.set("cross", { H, W, words, fill, cur, pos, checked, done }); }
  acts() { return [{ id: "check", label: "Check" }, { id: "reveal", label: "Reveal" }, { id: "new", label: "New puzzle" }]; }
  act(id) {
    if (id === "new") this.fresh();
    else if (id === "check") this.checked = true;
    else if (id === "reveal") { this.words.forEach((p) => this.cells(p).forEach(([r, c], k) => { this.fill[`${r},${c}`] = p.w[k]; })); this.done = true; }
    this.save(); this.draw();
  }
  cells(p) { return [...p.w].map((_, k) => (p.d === "across" ? [p.r, p.c + k] : [p.r + k, p.c])); }
  answer() { const a = {}; this.words.forEach((p) => this.cells(p).forEach(([r, c], k) => { a[`${r},${c}`] = p.w[k]; })); return a; }
  draw() {
    const ans = this.answer(), p = this.words[this.cur], on = new Set(this.cells(p).map(([r, c]) => `${r},${c}`)), [sr, sc] = this.cells(p)[this.pos];
    const nums = {}; this.words.forEach((q) => { nums[`${q.r},${q.c}`] = q.n; });
    const sz = Math.floor(Math.min(64, 760 / this.H, 820 / this.W));
    let g = "";
    for (let r = 0; r < this.H; r++) for (let c = 0; c < this.W; c++) {
      const k = `${r},${c}`;
      if (!ans[k]) { g += `<div class="cc x"></div>`; continue; }
      const f = this.fill[k] || "", cls = ["cc", r === sr && c === sc ? "sel" : on.has(k) ? "w" : "", this.checked && f ? (f === ans[k] ? "ok" : "bad") : ""].join(" ");
      g += `<button class="${cls}" data-cell="${k}" style="font-size:${Math.round(sz * 0.55)}px">${nums[k] ? `<i>${nums[k]}</i>` : ""}${f}</button>`;
    }
    const list = (d) => this.words.map((q, i) => q.d === d ? `<button data-w="${i}" class="${i === this.cur ? "on" : ""} ${this.cells(q).every(([r, c], k) => this.fill[`${r},${c}`] === q.w[k]) ? "done" : ""}"><b>${q.n}.</b> ${esc(q.clue)}</button>` : "").join("");
    const row = (s) => `<div class="kr">${[...s].map((k) => k === "<" ? `<button class="k w" data-k="BACK">⌫</button>` : `<button class="k" data-k="${k}">${k}</button>`).join("")}</div>`;
    this.card.stage(`<div class="cg" style="grid-template-columns:repeat(${this.W},${sz}px);grid-template-rows:repeat(${this.H},${sz}px)">${g}</div>
      <div class="col"><div class="clue">${p.n} ${p.d}: ${esc(p.clue)}</div><div class="kb s">${row("QWERTYUIOP")}${row("ASDFGHJKL")}${row("ZXCVBNM<")}<div class="kr"><button class="k w mic" data-k="MIC"><ha-icon icon="mdi:microphone"></ha-icon></button><span class="hint">or say the answer</span></div></div>
      <div class="cl"><div><h3>Across</h3>${list("across")}</div><div><h3>Down</h3>${list("down")}</div></div></div>`);
    this.card.msg(this.done ? "🎉 All done!" : "Tap a square or a clue · tap again to turn");
  }
  click(e) {
    const cell = e.target.closest("[data-cell]"), w = e.target.closest("[data-w]"), k = e.target.closest("[data-k]");
    if (cell) {
      const [r, c] = cell.dataset.cell.split(",").map(Number);
      const hits = this.words.map((q, i) => [i, this.cells(q).findIndex(([rr, cc]) => rr === r && cc === c)]).filter(([, j]) => j >= 0);
      const same = hits.find(([i]) => i === this.cur), cur = this.cells(this.words[this.cur])[this.pos];
      const pick = same && cur[0] === r && cur[1] === c && hits.length > 1 ? hits.find(([i]) => i !== this.cur) : same || hits[0];
      [this.cur, this.pos] = pick;
    } else if (w) { this.cur = +w.dataset.w; this.pos = Math.max(0, this.cells(this.words[this.cur]).findIndex(([r, c]) => !this.fill[`${r},${c}`])); }
    else if (k) { if (k.dataset.k === "MIC") return this.card.listen((t) => this.voice(t)); this.key(k.dataset.k); return; }
    else return;
    this.save(); this.draw();
  }
  voice(text) {   // the answer to any clue fills that clue; otherwise it goes in the highlighted one if it fits
    const heard = text.toUpperCase().replace(/[^A-Z ]/g, " ").trim(), w = heard.replace(/ /g, "");
    const hit = this.words.findIndex((q) => q.w === w || heard.split(/\s+/).includes(q.w));
    if (hit >= 0) { this.cur = hit; this.pos = 0; for (const ch of this.words[hit].w) this.key(ch); return; }
    const p = this.words[this.cur], cs = this.cells(p);
    if (w.length !== cs.length) { this.card.msg(`Heard "${heard.toLowerCase()}": not an answer here, and ${p.n} ${p.d} needs ${cs.length} letters`); return; }
    this.pos = 0; for (const ch of w) this.key(ch);
  }
  key(k) {
    const p = this.words[this.cur], cs = this.cells(p);
    if (k === "BACK") {
      const key = cs[this.pos].join(",");
      if (this.fill[key]) delete this.fill[key]; else if (this.pos > 0) { this.pos--; delete this.fill[cs[this.pos].join(",")]; }
    } else if (/^[A-Z]$/.test(k)) {
      this.fill[cs[this.pos].join(",")] = k; this.checked = false;
      if (this.pos < cs.length - 1) this.pos++;
      else { const nxt = this.words.findIndex((q, i) => i > this.cur && this.cells(q).some(([r, c]) => !this.fill[`${r},${c}`])); if (nxt >= 0) { this.cur = nxt; this.pos = this.cells(this.words[nxt]).findIndex(([r, c]) => !this.fill[`${r},${c}`]); } }
      const ans = this.answer(); this.done = Object.keys(ans).every((x) => this.fill[x] === ans[x]);
    } else return;
    this.save(); this.draw();
  }
}

/* ───────── Word finder ───────── */
const DIRS = [[0, 1], [1, 0], [1, 1], [-1, 1], [0, -1], [-1, 0], [-1, -1], [1, -1]];
class WordFinder {
  constructor(card) { this.card = card; const s = store.get("search", null); if (s?.grid) Object.assign(this, s); else this.fresh("Animals"); }
  fresh(theme) {
    const N = 12;
    for (;;) {
      const G = Array.from({ length: N }, () => Array(N).fill("")), words = [];
      for (const w of shuffle(THEMES[theme].split(" ")).slice(0, 10)) {
        for (let t = 0; t < 200; t++) {
          const [dr, dc] = DIRS[rnd(t < 120 ? 4 : 8)], r = rnd(N), c = rnd(N), er = r + dr * (w.length - 1), ec = c + dc * (w.length - 1);
          if (er < 0 || er >= N || ec < 0 || ec >= N) continue;
          if ([...w].every((ch, k) => !G[r + dr * k][c + dc * k] || G[r + dr * k][c + dc * k] === ch)) {
            [...w].forEach((ch, k) => { G[r + dr * k][c + dc * k] = ch; }); words.push({ w, r, c, dr, dc }); break;
          }
        }
      }
      if (words.length < 8) continue;
      const AZ = "ABCDEFGHIJKLMNOPRSTUWY";
      Object.assign(this, { theme, N, grid: G.map((row) => row.map((ch) => ch || AZ[rnd(AZ.length)]).join("")), words, found: [] });
      this.save(); return;
    }
  }
  save() { const { theme, N, grid, words, found } = this; store.set("search", { theme, N, grid, words, found }); }
  acts() { return [{ id: "new", label: "New puzzle" }]; }
  act() { this.fresh(this.theme); this.draw(); }
  draw() {
    const sz = 66, col = {};
    const PAL = ["#f87171", "#60a5fa", "#4ade80", "#facc15", "#c084fc", "#fb923c", "#2dd4bf", "#f472b6", "#a3e635", "#38bdf8"];
    this.found.forEach((w, n) => { const p = this.words.find((q) => q.w === w); [...p.w].forEach((_, k) => { col[`${p.r + p.dr * k},${p.c + p.dc * k}`] = PAL[n % PAL.length]; }); });
    let g = "";
    for (let r = 0; r < this.N; r++) for (let c = 0; c < this.N; c++) g += `<div class="fc" data-rc="${r},${c}" style="${col[`${r},${c}`] ? `background:${col[`${r},${c}`]}88` : ""}">${this.grid[r][c]}</div>`;
    this.card.stage(`<div class="fg" style="grid-template-columns:repeat(${this.N},${sz}px);grid-template-rows:repeat(${this.N},${sz}px)">${g}</div>
      <div class="side"><div class="card"><div class="fl">${this.words.map((p) => `<span class="${this.found.includes(p.w) ? "done" : ""}">${p.w}</span>`).join("")}</div></div>
      <div class="info" style="text-align:left;max-width:none">Slide your finger across a word. Words run in any direction.</div>
      <div class="themes">${Object.keys(THEMES).map((t) => `<button class="pill ${t === this.theme ? "on" : ""}" data-theme="${t}">${t}</button>`).join("")}</div></div>`);
    this.card.msg(this.found.length === this.words.length ? "🎉 You found them all!" : `${this.theme} · ${this.found.length} of ${this.words.length} found`);
    const grid = this.card.root.querySelector(".fg");
    const at = (e) => { const el = this.card.root.elementFromPoint(e.clientX, e.clientY)?.closest?.("[data-rc]"); return el ? el.dataset.rc.split(",").map(Number) : null; };
    const line = (a, b) => {
      const dr = b[0] - a[0], dc = b[1] - a[1], n = Math.max(Math.abs(dr), Math.abs(dc));
      if (dr && dc && Math.abs(dr) !== Math.abs(dc)) return null;
      return Array.from({ length: n + 1 }, (_, k) => [a[0] + Math.sign(dr) * k, a[1] + Math.sign(dc) * k]);
    };
    const mark = (cells) => { grid.querySelectorAll(".drag").forEach((x) => x.classList.remove("drag")); (cells || []).forEach(([r, c]) => grid.querySelector(`[data-rc="${r},${c}"]`)?.classList.add("drag")); };
    grid.onpointerdown = (e) => { this.start = at(e); this.path = this.start ? [this.start] : null; mark(this.path); grid.setPointerCapture?.(e.pointerId); };
    grid.onpointermove = (e) => { if (!this.start) return; const p = at(e); if (p) { const l = line(this.start, p); if (l) { this.path = l; mark(l); } } };
    grid.onpointerup = grid.onpointercancel = () => {
      if (!this.start) return;
      const s = (this.path || []).map(([r, c]) => this.grid[r][c]).join(""), back = [...s].reverse().join("");
      const hit = this.words.find((p) => !this.found.includes(p.w) && (p.w === s || p.w === back) && s.length > 1);
      this.start = null; this.path = null;
      if (hit) { this.found.push(hit.w); this.save(); this.draw(); } else mark(null);
    };
  }
  click(e) { const t = e.target.closest("[data-theme]"); if (t) { this.fresh(t.dataset.theme); this.draw(); } }
}

/* ───────── Rare Finds (our own take on rarity trivia like Krillion) ─────────
 * Seven "name a ..." questions, 40 seconds each. Any right answer scores, rarer ones score more.
 * One question: "Question|common|good|rare|deep", answers comma-separated, spellings joined with "/". */
// Tiers: the four lists, the single "One in a Krillion" answer, and "Too clever" (a loophole the AI judge allows).
// Each line below: Question|common|good|rare|deep cut|krillion (answers comma-separated, aliases with "/").
const RARE_PTS = [10, 30, 60, 85, 100, 15], RARE_TIER = ["Common", "Good", "Rare", "Deep cut", "One in a Krillion", "Too clever"];
const RARE = `Name a planet in our solar system|Earth,Mars,Jupiter,Saturn|Venus,Mercury|Neptune||Uranus
Name a Canadian province or territory|Alberta,Ontario,British Columbia/BC,Quebec|Manitoba,Saskatchewan,Nova Scotia|New Brunswick,Newfoundland and Labrador/Newfoundland,Prince Edward Island/PEI|Yukon,Northwest Territories/NWT|Nunavut
Name a US state that touches Canada|Washington,Montana,Michigan,New York,Alaska|Maine,Minnesota,North Dakota,Idaho,Vermont|New Hampshire,Pennsylvania||Ohio
Name an NHL team|Oilers,Maple Leafs/Leafs,Canadiens/Habs,Bruins,Rangers,Flames|Penguins,Blackhawks,Red Wings,Canucks,Lightning,Kings,Golden Knights,Avalanche|Senators,Jets,Stars,Wild,Flyers,Capitals,Panthers,Islanders,Devils,Sabres,Blues|Predators,Hurricanes,Kraken,Ducks,Sharks,Blue Jackets|Mammoth
Name an MLB team|Dodgers,Yankees,Blue Jays,Red Sox,Cubs|Giants,Mets,Braves,Astros,Cardinals,Phillies|Mariners,Padres,Tigers,Orioles,Twins,Brewers,Rangers,Angels,Guardians,White Sox,Reds|Pirates,Royals,Rockies,Marlins,Rays,Nationals,Athletics/As|Diamondbacks
Name a color of the rainbow|Red,Blue,Green,Yellow|Orange,Purple|Violet||Indigo
Name an ocean|Pacific,Atlantic|Indian,Arctic|||Southern/Antarctic
Name a continent|Africa,Asia,Europe,North America|South America,Australia/Oceania|||Antarctica
Name a red fruit|Apple,Strawberry,Cherry|Raspberry,Watermelon,Tomato|Cranberry,Pomegranate|Lychee,Currant/Red currant,Goji,Dragon fruit|Rambutan
Name a dog breed|Labrador/Lab,Golden Retriever,German Shepherd,Poodle,Bulldog|Beagle,Husky,Chihuahua,Dachshund,Boxer,Pug|Corgi,Rottweiler,Shih Tzu,Great Dane,Border Collie,Doberman,Yorkie/Yorkshire Terrier|Vizsla,Weimaraner,Samoyed,Shiba Inu,Newfoundland,Saint Bernard/St Bernard,Akita,Whippet,Bernese Mountain Dog/Bernese|Basenji
Name a Disney animated movie|Frozen,The Lion King/Lion King,Moana,Aladdin|Cinderella,Encanto,Tangled,Beauty and the Beast,The Little Mermaid/Little Mermaid,Zootopia|Mulan,Pocahontas,Bambi,Dumbo,Snow White,Peter Pan,Wish,Raya and the Last Dragon/Raya|Hercules,Tarzan,Bolt,Lilo and Stitch,Big Hero 6,Wreck-It Ralph,The Jungle Book/Jungle Book,Pinocchio,Fantasia,The Emperors New Groove/Emperors New Groove,Treasure Planet,Atlantis,Brother Bear,Meet the Robinsons,Robin Hood|Strange World
Name a Pixar movie|Toy Story,Cars,Finding Nemo,Up,Inside Out|Monsters Inc,Coco,The Incredibles/Incredibles,Ratatouille,WALL-E|Brave,Luca,Soul,Onward,Turning Red,Elemental,Finding Dory|A Bugs Life/Bugs Life,The Good Dinosaur/Good Dinosaur,Lightyear,Monsters University|Elio
Name a green vegetable|Broccoli,Lettuce,Peas,Cucumber,Spinach|Green beans/Beans,Celery,Kale,Zucchini,Asparagus|Brussels sprouts,Cabbage,Green pepper,Avocado,Okra,Edamame|Bok choy,Artichoke,Leek,Arugula,Chard,Collards,Fennel|Kohlrabi
Name an animal that lives in the ocean|Shark,Whale,Dolphin,Octopus,Fish|Jellyfish,Seal,Starfish/Sea star,Crab,Turtle/Sea turtle|Squid,Lobster,Seahorse,Stingray/Ray,Walrus,Orca,Clownfish,Eel|Narwhal,Manatee,Sea otter,Barracuda,Anglerfish,Sea urchin,Krill,Beluga,Swordfish,Marlin,Pufferfish/Puffer|Nudibranch
Name a musical instrument|Piano,Guitar,Drums/Drum,Violin|Trumpet,Flute,Saxophone,Cello,Clarinet|Harp,Trombone,Ukulele,Tuba,Harmonica,Banjo,Xylophone,Accordion,Keyboard,Bass|Oboe,Bassoon,Viola,Piccolo,French horn,Mandolin,Sitar,Bagpipes,Triangle,Tambourine,Glockenspiel,Harpsichord|Didgeridoo
Name a country in Europe|France,Germany,Italy,Spain,England/United Kingdom/UK|Portugal,Greece,Ireland,Netherlands/Holland,Switzerland,Sweden,Norway|Poland,Belgium,Austria,Denmark,Finland,Iceland,Scotland,Ukraine,Croatia,Czechia/Czech Republic|Albania,Andorra,Belarus,Bosnia,Bulgaria,Estonia,Hungary,Latvia,Lithuania,Luxembourg,Malta,Moldova,Monaco,Montenegro,North Macedonia/Macedonia,Romania,San Marino,Serbia,Slovakia,Slovenia,Vatican City/Vatican,Kosovo,Wales,Cyprus|Liechtenstein
Name a kind of tree|Oak,Pine,Maple,Palm|Birch,Apple,Spruce,Willow,Cedar,Redwood|Elm,Ash,Fir,Poplar,Aspen,Cherry,Cypress,Sequoia,Magnolia|Baobab,Sycamore,Hickory,Juniper,Larch,Yew,Eucalyptus,Banyan,Beech,Alder,Hemlock,Dogwood,Ginkgo|Tamarack
Name a breakfast food|Pancakes,Eggs,Cereal,Bacon,Toast|Waffles,Oatmeal,French toast,Sausage,Bagel|Muffin,Yogurt,Hash browns,Granola,Croissant,Omelette/Omelet|Crepes,Porridge,Eggs Benedict,Frittata,Biscuits,Scone,Smoothie,Breakfast burrito,Danish,Quiche|Grits
Name a pizza topping|Pepperoni,Cheese,Mushrooms,Sausage|Green peppers/Peppers,Onions,Olives,Pineapple,Ham,Bacon|Spinach,Tomatoes,Chicken,Jalapenos,Beef,Basil|Anchovies,Artichokes,Feta,Garlic,Arugula,Prosciutto,Salami,Shrimp,Broccoli,Corn|Capers
Name a superhero|Spider-Man/Spiderman,Batman,Superman,Iron Man|Wonder Woman,Captain America,Hulk,Thor,Black Panther,Flash|Aquaman,Wolverine,Black Widow,Ant-Man/Antman,Captain Marvel,Doctor Strange,Green Lantern,Hawkeye|Cyclops,Storm,Daredevil,Deadpool,Shazam,Falcon,Vision,Scarlet Witch,Green Arrow,Robin,Supergirl,Nightwing,Groot,Rocket,Gamora,Silver Surfer,Ms Marvel|Moon Knight
Name a farm animal|Cow,Pig,Chicken,Horse,Sheep|Goat,Duck,Donkey,Turkey|Rooster,Llama,Alpaca,Goose,Rabbit,Ox|Mule,Bison,Yak,Emu,Ostrich,Water buffalo,Peacock,Quail|Guinea fowl
Name a sport played with a ball|Soccer,Basketball,Football,Baseball,Tennis|Volleyball,Golf,Rugby|Cricket,Bowling,Softball,Dodgeball,Ping pong/Table tennis,Lacrosse|Handball,Water polo,Polo,Squash,Racquetball,Pickleball,Croquet,Billiards/Pool,Kickball,Netball,Bocce|Jai alai
Name something in a kitchen|Fridge/Refrigerator,Stove,Oven,Sink,Microwave|Toaster,Dishwasher,Spoon,Fork,Knife,Plate,Pan|Kettle,Blender,Spatula,Cutting board,Pot,Cup,Bowl|Whisk,Ladle,Grater,Peeler,Tongs,Rolling pin,Can opener,Apron,Oven mitt,Strainer|Colander
Name a body part|Head,Arm,Leg,Hand,Foot,Eye|Nose,Ear,Mouth,Knee,Elbow,Finger|Shoulder,Toe,Neck,Chin,Wrist,Ankle,Heart,Brain,Thumb|Spleen,Femur,Pancreas,Kidney,Liver,Clavicle,Tibia,Earlobe,Eyebrow,Knuckle,Lung,Spine|Uvula
Name a shape|Circle,Square,Triangle,Rectangle|Star,Heart,Oval,Diamond|Pentagon,Hexagon,Octagon,Cube,Sphere|Rhombus,Trapezoid,Parallelogram,Decagon,Pyramid,Cylinder,Cone,Crescent,Ellipse,Kite|Heptagon
Name a Winter Olympic sport|Hockey,Figure skating,Skiing,Snowboarding|Speed skating,Bobsled,Curling,Luge|Ski jumping,Biathlon,Skeleton,Short track|Nordic combined,Cross-country skiing,Freestyle skiing,Moguls,Slalom|Ski mountaineering
Name a dinosaur|T-Rex/Tyrannosaurus/Tyrannosaurus Rex,Triceratops,Stegosaurus,Velociraptor/Raptor|Brachiosaurus,Pterodactyl,Spinosaurus,Diplodocus|Ankylosaurus,Brontosaurus,Allosaurus,Parasaurolophus,Iguanodon|Pachycephalosaurus,Edmontosaurus,Albertosaurus,Carnotaurus,Dilophosaurus,Gallimimus,Compsognathus,Argentinosaurus,Giganotosaurus,Oviraptor,Microraptor|Therizinosaurus
Name a city or town in Alberta|Edmonton,Calgary|Red Deer,Lethbridge,Banff,Fort McMurray|Medicine Hat,Grande Prairie,St Albert,Sherwood Park,Jasper,Airdrie,Spruce Grove,Canmore|Camrose,Lloydminster,Leduc,Okotoks,Cochrane,Brooks,Cold Lake,Lacombe,Fort Saskatchewan,Beaumont,Stony Plain,Drumheller,Hinton|Wetaskiwin
Name a country in South America|Brazil,Argentina,Peru,Chile,Colombia|Venezuela,Ecuador,Bolivia|Uruguay,Paraguay|Guyana,French Guiana|Suriname
Name a candy bar|Snickers,Kit Kat,Twix,Mars,Hershey|Reeses,Milky Way,Coffee Crisp,Aero,Crunch|Oh Henry,Caramilk,3 Musketeers/Three Musketeers,Butterfinger,Wunderbar,Mr Big,Smarties|Eat-More/Eat More,Big Turk,Baby Ruth,Payday,Almond Joy,Mounds,Crispy Crunch,Skor,Heath,100 Grand,Toblerone|Mirage
Name a board game|Monopoly,Chess,Scrabble,Checkers,Clue|Sorry,Candy Land,Battleship,Connect Four,Trouble,Game of Life/Life|Risk,Operation,Guess Who,Snakes and Ladders,Jenga,Pictionary,Catan/Settlers of Catan|Ticket to Ride,Backgammon,Othello,Stratego,Carcassonne,Pandemic,Scattergories,Boggle,Trivial Pursuit,Cranium,Mouse Trap,Hungry Hungry Hippos,Azul,Wingspan,Go|Mancala
Name a bird|Robin,Eagle,Owl,Parrot,Penguin,Crow|Blue jay,Cardinal,Duck,Pigeon,Hawk,Flamingo,Hummingbird|Goose,Swan,Peacock,Seagull,Woodpecker,Ostrich,Sparrow,Chickadee,Magpie,Loon,Pelican,Turkey|Albatross,Puffin,Toucan,Kingfisher,Heron,Crane,Kiwi,Emu,Raven,Falcon,Osprey,Condor,Vulture,Wren,Finch,Starling,Oriole,Nuthatch,Cassowary,Kookaburra|Ptarmigan
Name a pasta shape|Spaghetti,Macaroni,Penne,Lasagna|Fettuccine,Ravioli,Rotini,Linguine,Bow tie/Farfalle|Rigatoni,Tortellini,Ziti,Shells,Angel hair,Gnocchi|Orzo,Orecchiette,Fusilli,Pappardelle,Ditalini,Cavatappi,Bucatini,Conchiglie,Gemelli,Manicotti,Cannelloni,Tagliatelle,Campanelle,Vermicelli|Radiatori
Name something yellow|Banana,Sun,Lemon,School bus/Bus|Corn,Cheese,Duckling,Taxi,Pencil,Sunflower|Butter,Mustard,Egg yolk/Yolk,Pineapple,Canary,Bee,Daffodil|Dandelion,Lightning,Tennis ball,Minion,Pikachu,Big Bird,SpongeBob,Highlighter,Rubber duck,Gold|Saffron
Name a Harry Potter character|Harry,Hermione,Ron,Dumbledore,Voldemort|Hagrid,Snape,Draco/Malfoy,Neville,Ginny|Dobby,Sirius,Luna,McGonagall,Fred,George,Lupin|Hedwig,Bellatrix,Cedric,Cho,Dudley,Petunia,Vernon,Filch,Flitwick,Sprout,Trelawney,Moody,Lockhart,Fawkes,Tonks,Percy,Quirrell,Umbridge,Lucius,Peeves,Moaning Myrtle/Myrtle,Scabbers,Crookshanks,Buckbeak,Slughorn,Grindelwald|Kreacher
Name something at the beach|Sand,Water,Waves,Towel,Umbrella|Sunscreen,Seashells/Shells,Bucket,Shovel,Surfboard,Sandcastle|Lifeguard,Seagull,Crab,Swimsuit,Sunglasses,Cooler,Beach ball,Kite|Pier,Driftwood,Seaweed,Boardwalk,Flip flops,Snorkel,Lighthouse,Starfish,Jellyfish,Volleyball,Sandals|Tide pool
Name a fruit|Apple,Banana,Orange,Grape,Strawberry|Watermelon,Pineapple,Mango,Peach,Pear,Cherry,Lemon,Blueberry|Kiwi,Plum,Raspberry,Lime,Cantaloupe,Coconut,Grapefruit,Apricot,Papaya,Pomegranate,Blackberry,Nectarine,Tangerine,Clementine|Guava,Lychee,Fig,Date,Persimmon,Passion fruit,Dragon fruit,Starfruit,Kumquat,Quince,Gooseberry,Elderberry,Durian,Jackfruit,Mulberry,Rambutan,Huckleberry|Saskatoon berry/Saskatoon
Name a vegetable|Carrot,Broccoli,Potato,Corn,Lettuce|Tomato,Onion,Cucumber,Peas,Celery,Spinach,Pepper|Cauliflower,Zucchini,Cabbage,Green beans,Mushroom,Asparagus,Kale,Squash,Pumpkin,Beet,Sweet potato,Garlic|Radish,Turnip,Parsnip,Eggplant,Artichoke,Leek,Brussels sprouts,Okra,Rutabaga,Kohlrabi,Bok choy,Shallot,Yam,Fennel,Chard,Watercress,Arugula|Jicama
Name a country in Asia|China,Japan,India,Korea/South Korea|Thailand,Vietnam,Philippines,Indonesia,Pakistan,Russia|Malaysia,Singapore,Nepal,Mongolia,Iran,Iraq,Saudi Arabia,Israel,Turkey,Bangladesh,Afghanistan,Sri Lanka,North Korea,Taiwan|Laos,Cambodia,Myanmar/Burma,Kazakhstan,Uzbekistan,Kyrgyzstan,Tajikistan,Turkmenistan,Maldives,Brunei,Oman,Yemen,Qatar,Kuwait,Bahrain,Jordan,Lebanon,Syria,Georgia,Armenia,Azerbaijan,East Timor/Timor-Leste,United Arab Emirates/UAE|Bhutan
Name a country in Africa|Egypt,South Africa,Kenya,Nigeria|Morocco,Ethiopia,Ghana,Madagascar,Somalia,Sudan|Algeria,Tanzania,Uganda,Libya,Tunisia,Zimbabwe,Rwanda,Congo,Senegal,Cameroon,Angola,Namibia,Mali|Botswana,Zambia,Malawi,Mozambique,Niger,Chad,Burkina Faso,Benin,Togo,Liberia,Sierra Leone,Guinea,Gambia,Gabon,Eritrea,Djibouti,Lesotho,Mauritius,Seychelles,Cape Verde,Comoros,Mauritania,Burundi,South Sudan,Ivory Coast,Equatorial Guinea|Eswatini/Swaziland
Name a US state|California,Texas,Florida,New York,Alaska,Hawaii|Washington,Arizona,Nevada,Colorado,Montana,Oregon,Ohio,Michigan,Georgia|Utah,Idaho,Wyoming,Maine,Vermont,Kansas,Oklahoma,Tennessee,Kentucky,Virginia,Louisiana,Illinois,Minnesota,Wisconsin,Pennsylvania,New Jersey,Massachusetts,Missouri,Iowa,Indiana,Alabama,North Carolina,South Carolina|Rhode Island,Connecticut,New Hampshire,Nebraska,North Dakota,South Dakota,Arkansas,Mississippi,West Virginia,Maryland,New Mexico|Delaware
Name a world capital city|London,Paris,Ottawa,Washington,Tokyo,Rome|Berlin,Madrid,Beijing,Moscow,Mexico City,Dublin,Athens|Canberra,Cairo,Seoul,Bangkok,Lisbon,Amsterdam,Stockholm,Oslo,Copenhagen,Vienna,Brussels,Buenos Aires,New Delhi,Havana,Lima|Helsinki,Reykjavik,Warsaw,Prague,Budapest,Bern,Nairobi,Wellington,Santiago,Bogota,Caracas,Quito,Brasilia,Manila,Hanoi,Jakarta,Kathmandu,Ankara,Tehran,Riyadh,Doha,Kyiv/Kiev,Bucharest,Sofia,Belgrade,Tallinn,Riga,Vilnius,Montevideo,Accra|Ulaanbaatar
Name a Canadian city|Toronto,Vancouver,Montreal,Calgary,Edmonton,Ottawa|Winnipeg,Quebec City,Halifax,Victoria,Regina,Saskatoon|Hamilton,London,Kelowna,Kingston,Windsor,Moncton,Fredericton,Charlottetown,St Johns,Whitehorse,Yellowknife,Mississauga,Red Deer,Kamloops|Sudbury,Thunder Bay,Nanaimo,Prince George,Lethbridge,Medicine Hat,Brandon,Moose Jaw,Sherbrooke,Gatineau,Laval,Saint John,Sault Ste Marie,Timmins,Trois-Rivieres|Iqaluit
Name a car brand|Ford,Toyota,Honda,Chevrolet/Chevy,Tesla|BMW,Mercedes,Nissan,Jeep,Dodge,Hyundai,Volkswagen/VW,Kia|Audi,Subaru,Mazda,GMC,Ram,Lexus,Porsche,Ferrari,Lamborghini,Volvo,Cadillac,Chrysler,Buick|Acura,Infiniti,Lincoln,Mitsubishi,Genesis,Rivian,Fiat,Alfa Romeo,Maserati,Bentley,Rolls-Royce,Aston Martin,Bugatti,McLaren,Mini,Jaguar,Land Rover,Lotus,Lucid|Polestar
Name a fast food restaurant|McDonalds,Burger King,Wendys,Subway,Tim Hortons/Tims|KFC,Taco Bell,A&W,Pizza Hut,Dominos,Starbucks,Dairy Queen/DQ|Chipotle,Popeyes,Five Guys,Harveys,Arbys,Chick-fil-A,Mary Browns,Little Caesars,Dennys,Sonic,In-N-Out|Wingstop,Panda Express,Jack in the Box,Carls Jr,Culvers,Whataburger,Shake Shack,Freshii,Quiznos,Jimmy Johns,Panera,Smashburger,Booster Juice,Fatburger,Chuck E Cheese,Hardees|Edo Japan
Name a Pokemon|Pikachu,Charizard,Bulbasaur,Squirtle,Charmander|Eevee,Jigglypuff,Mewtwo,Mew,Snorlax,Psyduck,Meowth,Gengar|Lucario,Gyarados,Dragonite,Magikarp,Onix,Togepi,Vulpix,Ditto,Lapras,Machamp,Greninja,Piplup,Mimikyu|Wobbuffet,Slowpoke,Ekans,Arbok,Geodude,Zubat,Sylveon,Umbreon,Rayquaza,Lugia,Ho-Oh,Celebi,Garchomp,Tyranitar,Blaziken,Sceptile,Rowlet,Sprigatito,Fuecoco,Quaxly,Gardevoir,Cubone,Haunter,Abra|Bidoof
Name a Star Wars character|Luke Skywalker/Luke,Darth Vader/Vader,Yoda,Han Solo/Han,Leia/Princess Leia|Chewbacca/Chewie,R2-D2/R2D2,C-3PO/C3PO,Obi-Wan/Obi-Wan Kenobi/Kenobi,Grogu/Baby Yoda,Mandalorian/Mando|Kylo Ren,Rey,Finn,Poe,Palpatine/Emperor,Anakin,Boba Fett,Jabba,Padme,BB-8/BB8,Lando,Ahsoka|Mace Windu,Qui-Gon,Count Dooku/Dooku,Darth Maul/Maul,General Grievous/Grievous,Jar Jar/Jar Jar Binks,Wedge,Admiral Ackbar/Ackbar,Greedo,Jyn Erso,Cassian,K-2SO,Ezra,Thrawn,Bossk,Rose,Snoke,Hux,Cad Bane|Watto
Name a Mario character|Mario,Luigi,Bowser,Peach/Princess Peach|Yoshi,Toad,Donkey Kong,Wario,Daisy|Waluigi,Rosalina,Koopa,Goomba,Boo,Shy Guy,Bowser Jr,Diddy Kong,Toadette,Birdo|Kamek,Lakitu,Dry Bones,King Boo,Pauline,Cappy,Piranha Plant,Chain Chomp,Bob-omb,Blooper,Petey Piranha,Koopa Troopa,Funky Kong,Cranky Kong,Hammer Bro,Thwomp,Magikoopa,Kooper|Nabbit
Name a kind of cheese|Cheddar,Mozzarella,Swiss,Parmesan|Brie,Feta,Gouda,Cream cheese,Provolone,Monterey Jack/Jack|Blue cheese,Ricotta,Cottage cheese,Colby,Havarti,Pepper jack,Camembert,Mascarpone,Muenster,Goat cheese|Gruyere,Manchego,Halloumi,Paneer,Asiago,Emmental,Edam,Roquefort,Gorgonzola,Stilton,Burrata,Pecorino,Fontina,Limburger,Raclette,Queso fresco,Boursin,Jarlsberg|Oka
Name a dessert|Cake,Ice cream,Cookies,Pie,Brownies|Cupcake,Cheesecake,Pudding,Donut/Doughnut,Jello,Apple pie|Tiramisu,Sundae,Cobbler,Fudge,Muffin,Popsicle,Milkshake,Smores,Churros,Butter tart,Nanaimo bar,Rice Krispie square|Creme brulee,Baklava,Mousse,Eclair,Macaron,Cannoli,Flan,Trifle,Sorbet,Gelato,Profiterole,Strudel,Parfait,Souffle,Panna cotta,Beavertail,Tres leches,Mochi|Pavlova
Name a flower|Rose,Tulip,Daisy,Sunflower|Lily,Daffodil,Dandelion,Orchid,Lavender,Carnation|Poppy,Violet,Marigold,Iris,Lilac,Peony,Pansy,Petunia,Hibiscus,Hydrangea,Magnolia,Lotus|Chrysanthemum/Mum,Begonia,Zinnia,Snapdragon,Dahlia,Gardenia,Jasmine,Azalea,Camellia,Geranium,Gladiolus,Crocus,Bluebell,Buttercup,Lupine,Wild rose,Hyacinth,Amaryllis,Poinsettia,Freesia,Aster,Calla lily|Foxglove
Name an insect|Ant,Bee,Fly,Butterfly,Mosquito|Ladybug,Grasshopper,Beetle,Dragonfly,Wasp,Cockroach,Moth|Cricket,Firefly,Caterpillar,Hornet,Termite,Flea,Praying mantis/Mantis,Stick bug,Bumblebee,Gnat|Earwig,Cicada,Aphid,Weevil,Silverfish,Katydid,Damselfly,Louse/Lice,Mayfly,Horsefly,Scarab,Water strider,Stink bug,Monarch,Bed bug|Lacewing
Name a reptile|Snake,Turtle,Lizard,Alligator,Crocodile|Iguana,Gecko,Chameleon,Tortoise,Rattlesnake,Cobra,Python|Komodo dragon,Boa,Anaconda,Gila monster,Bearded dragon,Sea turtle,Garter snake,Viper|Gharial,Caiman,Skink,Monitor lizard,Horned lizard,Mamba,Black mamba,Copperhead,Cottonmouth,King cobra,Basilisk,Anole,Leatherback,Snapping turtle|Tuatara
Name a wild animal found in Canada|Moose,Bear,Beaver,Deer,Wolf|Elk,Fox,Polar bear,Raccoon,Skunk,Coyote,Grizzly,Squirrel|Caribou,Lynx,Bobcat,Cougar,Porcupine,Otter,Muskrat,Bighorn sheep,Bison,Mountain goat,Rabbit,Badger,Weasel|Wolverine,Marten,Fisher,Marmot,Muskox,Ermine,Mink,Pronghorn,Arctic fox,Narwhal,Beluga,Walrus,Chipmunk,Gopher,Vole,Shrew,Snowshoe hare|Pika
Name a cat breed|Siamese,Persian,Tabby,Maine Coon|Sphynx,Ragdoll,Bengal,Calico|British Shorthair,Russian Blue,Scottish Fold,Abyssinian,Himalayan,Burmese,Manx|Birman,Devon Rex,Cornish Rex,Norwegian Forest,Savannah,Siberian,Tonkinese,Ocicat,Turkish Van,Egyptian Mau,Bombay,Exotic Shorthair,Somali,Balinese|Chartreux
Name a job|Doctor,Teacher,Police officer/Police,Firefighter,Nurse|Chef,Farmer,Pilot,Dentist,Lawyer,Mechanic,Vet,Engineer|Plumber,Electrician,Carpenter,Scientist,Artist,Pharmacist,Librarian,Accountant,Cashier,Baker,Mail carrier/Mailman,Programmer|Architect,Astronaut,Zookeeper,Lifeguard,Paramedic,Barber,Butcher,Welder,Surgeon,Judge,Journalist,Photographer,Florist,Tailor,Translator,Geologist,Optometrist,Locksmith|Meteorologist
Name a school subject|Math,Science,English,Reading,Gym/Phys Ed/PE|Art,Music,Social Studies,History,French,Spelling|Geography,Biology,Chemistry,Physics,Health,Writing,Drama,Spanish,Computer science/Coding|Algebra,Geometry,Calculus,Economics,Psychology,Band,Choir,Shop,Home Ec,Latin,Robotics,Statistics,Woodworking,Cooking,Law,Sociology|Philosophy
Name a sport|Hockey,Soccer,Basketball,Football,Baseball|Tennis,Golf,Swimming,Volleyball,Skiing,Running|Boxing,Wrestling,Gymnastics,Curling,Lacrosse,Cricket,Rugby,Skateboarding,Snowboarding,Cycling,Badminton,Bowling,Track|Fencing,Archery,Rowing,Sailing,Surfing,Diving,Judo,Karate,Polo,Water polo,Squash,Handball,Bobsled,Luge,Triathlon,Pickleball,Ultimate,Rock climbing,Kayaking,Equestrian,Weightlifting|Biathlon
Name an NBA team|Lakers,Raptors,Celtics,Bulls,Warriors|Heat,Knicks,Spurs,Rockets,Mavericks,Nets,76ers/Sixers|Clippers,Suns,Nuggets,Jazz,Bucks,Cavaliers/Cavs,Thunder,Trail Blazers/Blazers,Pistons,Hawks,Magic|Kings,Pacers,Timberwolves/Wolves,Pelicans,Hornets,Wizards|Grizzlies
Name an NFL team|Cowboys,Patriots,Packers,Chiefs,Steelers|Eagles,49ers/Niners,Seahawks,Bills,Giants,Bears,Broncos|Raiders,Dolphins,Jets,Ravens,Vikings,Rams,Chargers,Saints,Buccaneers/Bucs,Lions,Colts,Bengals|Browns,Titans,Texans,Falcons,Panthers,Cardinals,Commanders|Jaguars
Name a CFL team|Edmonton Elks/Elks,Calgary Stampeders/Stampeders/Stamps,Saskatchewan Roughriders/Roughriders/Riders|Toronto Argonauts/Argonauts/Argos,BC Lions/Lions,Winnipeg Blue Bombers/Blue Bombers/Bombers,Hamilton Tiger-Cats/Tiger-Cats/Ticats|Montreal Alouettes/Alouettes/Als||Ottawa Redblacks/Redblacks
Name a holiday|Christmas,Halloween,Easter,Thanksgiving,New Years/New Years Day|Valentines Day/Valentines,Canada Day,Birthday,Remembrance Day,Mothers Day,Fathers Day,Hanukkah|Family Day,Victoria Day,Labour Day,Boxing Day,St Patricks Day,Independence Day/Fourth of July,Diwali,Lunar New Year/Chinese New Year,Ramadan,Eid,Kwanzaa|Heritage Day,Groundhog Day,Earth Day,April Fools Day/April Fools,Passover,Yom Kippur,Rosh Hashanah,Holi,Vesak,Purim,Mardi Gras,Cinco de Mayo,Truth and Reconciliation Day,Easter Monday,Good Friday,Civic Holiday|Lohri
Name a gemstone|Diamond,Ruby,Emerald,Sapphire|Pearl,Amethyst,Opal,Topaz|Jade,Garnet,Turquoise,Aquamarine,Onyx,Quartz,Peridot|Tanzanite,Citrine,Lapis lazuli/Lapis,Moonstone,Tourmaline,Alexandrite,Zircon,Jasper,Agate,Obsidian,Malachite,Spinel,Beryl,Morganite,Tiger eye,Amber,Coral,Bloodstone|Ammolite
Name a chemical element|Oxygen,Hydrogen,Gold,Carbon,Iron|Silver,Helium,Nitrogen,Copper,Aluminum,Calcium|Neon,Sodium,Lead,Zinc,Uranium,Mercury,Platinum,Chlorine,Potassium,Sulfur,Tin,Titanium,Nickel|Argon,Lithium,Magnesium,Silicon,Phosphorus,Fluorine,Iodine,Cobalt,Chromium,Plutonium,Radium,Krypton,Xenon,Radon,Tungsten,Boron,Beryllium,Manganese,Arsenic,Bismuth,Barium,Cesium,Gallium,Germanium,Osmium,Iridium,Palladium,Selenium,Strontium,Vanadium,Zirconium|Einsteinium
Name a language|English,French,Spanish,Chinese,Mandarin|German,Italian,Japanese,Russian,Portuguese,Arabic,Korean|Hindi,Greek,Dutch,Punjabi,Polish,Tagalog,Hebrew,Turkish,Vietnamese,Cantonese,Ukrainian,Latin,Sign language/ASL|Swahili,Cree,Ojibwe,Gaelic,Welsh,Swedish,Norwegian,Danish,Finnish,Icelandic,Thai,Urdu,Bengali,Tamil,Persian/Farsi,Czech,Hungarian,Romanian,Esperanto,Klingon,Navajo,Hawaiian,Maori,Basque|Inuktitut
Name a kind of bread|White,Whole wheat,Sourdough,Bagel,Toast|Rye,Baguette,Pita,Croissant,Bun,Naan,Tortilla|Brioche,Ciabatta,Focaccia,Pretzel,Cornbread,English muffin,Banana bread,Garlic bread,Bannock,Biscuit,Flatbread,Roll|Challah,Pumpernickel,Soda bread,Chapati,Roti,Lavash,Matzo,Pandesal,Zucchini bread,Monkey bread,Babka,Fry bread,Paratha,Arepa,Crumpet,Scone,Panettone,Stollen|Injera
Name a drink|Water,Milk,Juice,Coffee,Tea|Pop/Soda,Hot chocolate,Lemonade,Smoothie,Milkshake,Orange juice,Apple juice|Iced tea,Root beer,Ginger ale,Chocolate milk,Sparkling water,Eggnog,Cider,Latte,Kombucha|Horchata,Chai,Matcha,Bubble tea/Boba,Lassi,Mate,Cappuccino,Espresso,Americano,Slushie,Gatorade,Tomato juice,Clamato,Coconut water,Cream soda,Punch,Mocha|Kefir
Name a spice or herb|Salt,Pepper,Cinnamon,Garlic|Basil,Oregano,Paprika,Ginger,Parsley,Chili powder,Mint|Cumin,Nutmeg,Thyme,Rosemary,Dill,Curry,Cilantro,Vanilla,Bay leaf,Sage,Cayenne,Turmeric|Cardamom,Cloves,Coriander,Saffron,Fennel,Allspice,Tarragon,Marjoram,Chives,Star anise,Sumac,Mustard seed,Lemongrass,Za'atar/Zaatar,Garam masala,Anise,Caraway,Juniper|Fenugreek
Name a kind of nut|Peanut,Almond,Walnut,Cashew|Pecan,Pistachio,Hazelnut,Coconut|Macadamia,Brazil nut,Chestnut,Pine nut|Acorn,Hickory,Beechnut,Butternut,Kola nut,Tiger nut,Pili nut,Filbert|Candlenut
Name a kind of vehicle|Car,Truck,Bus,Train,Plane,Bike/Bicycle|Motorcycle,Boat,Helicopter,Van,Taxi,Scooter,Tractor|Ambulance,Fire truck,Police car,Subway,Snowmobile,Skateboard,Jeep,SUV,Minivan,Limousine/Limo,RV,Canoe,Kayak,Sailboat,Rocket|Bulldozer,Forklift,Tank,Hovercraft,Gondola,Tram,Streetcar,Unicycle,Segway,Blimp,Hot air balloon,Submarine,Yacht,Ferry,Quad/ATV,Dirt bike,Golf cart,Monorail,Rickshaw,Sled,Dog sled|Zamboni
Name a piece of clothing|Shirt,Pants,Socks,Jacket,Hat,Shoes|Dress,Sweater,Hoodie,Shorts,Jeans,Coat,Skirt,Mittens,Gloves,Scarf|Boots,Pajamas,Toque/Tuque,Underwear,Vest,Tie,Belt,Leggings,Sweatpants,Swimsuit,Sandals,Cap|Overalls,Kilt,Poncho,Cardigan,Blazer,Tuxedo,Suspenders,Bow tie,Romper,Parka,Cape,Robe,Apron,Tank top,Turtleneck,Beret,Sombrero,Moccasins,Sari,Kimono,Onesie|Mukluks
Name a famous painter|Picasso,Van Gogh,Leonardo da Vinci/Da Vinci/Leonardo,Monet|Michelangelo,Rembrandt,Bob Ross,Andy Warhol/Warhol,Frida Kahlo/Kahlo,Salvador Dali/Dali|Matisse,Renoir,Cezanne,Raphael,Georgia OKeeffe/OKeeffe,Jackson Pollock/Pollock,Vermeer,Emily Carr,Tom Thomson,Banksy,Degas|Klimt,Munch,Kandinsky,Rothko,Magritte,Botticelli,Caravaggio,Goya,El Greco,Hokusai,Hopper,Seurat,Gauguin,Manet,Titian,Turner,Lawren Harris,Keith Haring,Basquiat,Rockwell,Mondrian|Norval Morrisseau
Name a Greek god or goddess|Zeus,Poseidon,Hades,Athena|Apollo,Aphrodite,Hera,Ares,Hermes,Artemis|Dionysus,Hephaestus,Demeter,Persephone,Nike,Eros,Cronus/Kronos,Gaia|Hestia,Helios,Selene,Eos,Hecate,Pan,Nyx,Iris,Hypnos,Morpheus,Nemesis,Tyche,Uranus,Rhea,Atlas,Prometheus,Thanatos,Asclepius,Themis,Eris|Hebe
Name a mythical creature|Dragon,Unicorn,Mermaid,Fairy|Vampire,Werewolf,Phoenix,Bigfoot/Sasquatch,Centaur,Troll,Giant,Ghost|Pegasus,Griffin/Gryphon,Minotaur,Cyclops,Goblin,Elf,Dwarf,Yeti,Loch Ness Monster/Nessie,Ogre,Gnome,Kraken,Leprechaun|Hydra,Medusa,Sphinx,Chimera,Basilisk,Banshee,Kelpie,Siren,Satyr,Wendigo,Thunderbird,Chupacabra,Manticore,Cerberus,Golem,Djinn/Genie,Selkie,Kitsune,Valkyrie,Nymph,Harpy,Pixie,Hippogriff,Jackalope|Ogopogo
Name a tool|Hammer,Screwdriver,Saw,Wrench,Drill|Pliers,Tape measure,Shovel,Ladder,Axe,Rake,Scissors|Level,Chisel,Sander,Crowbar,Clamp,Flashlight,Paintbrush,Hoe,Mallet,Stapler,File|Vise,Trowel,Socket wrench,Allen key/Hex key,Hacksaw,Jigsaw,Router,Plane,Soldering iron,Pickaxe,Sledgehammer,Wheelbarrow,Pitchfork,Spirit level,Utility knife,Caulking gun,Stud finder,Multimeter|Awl
Name a video game console|PlayStation/PS5,Xbox,Nintendo Switch/Switch|Wii,Game Boy,Nintendo 64/N64,DS/Nintendo DS|PlayStation 2/PS2,Xbox 360,GameCube,NES,Super Nintendo/SNES,3DS,PSP,Steam Deck|Sega Genesis/Genesis,Dreamcast,Atari,Wii U,Game Boy Advance/GBA,PS Vita/Vita,Sega Saturn/Saturn,Game Gear,Ouya,Intellivision,Colecovision,Neo Geo,TurboGrafx,Meta Quest/Quest|Virtual Boy
Name something about Christmas|Santa,Tree,Presents/Gifts,Snow,Reindeer|Stocking,Lights,Elf,Candy cane,Ornament,Wreath,Snowman,Cookies|Sleigh,Rudolph,Mistletoe,Tinsel,Star,Angel,Carols,Eggnog,Gingerbread,North Pole,Chimney,Bells|Nutcracker,Poinsettia,Holly,Frosty,Grinch,Scrooge,Advent calendar,Yule log,Nativity,Garland,Fruitcake,Wrapping paper,Elf on the Shelf,Mrs Claus,Dasher,Dancer,Prancer,Vixen,Comet,Cupid,Donner,Blitzen|Krampus
Name a Great Lake|Superior,Ontario|Michigan,Erie|||Huron
Name something you bring camping|Tent,Sleeping bag,Flashlight,Marshmallows|Cooler,Firewood,Matches,Lantern,Hot dogs,Bug spray,Chairs|Backpack,Water bottle,Pillow,Sunscreen,First aid kit,Map,Hatchet,Stove,Tarp,Rope,Hiking boots|Compass,Bear spray,Air mattress,Headlamp,Pocket knife,Hammock,Kettle,Dutch oven,Fishing rod,Paddle,Canoe,Smores,Playing cards,Rain jacket,Toque,Whistle,Tent pegs|Percolator
Name a dance|Ballet,Hip hop,Tap,Salsa,Waltz|Tango,Jazz,Square dance,Breakdance,Line dance,Macarena,Chicken dance|Swing,Disco,Polka,Cha cha,Foxtrot,Hula,Irish dance,Floss,Moonwalk,Limbo,Conga|Rumba,Samba,Mambo,Flamenco,Jive,Quickstep,Charleston,Lindy hop,Hokey pokey,Bhangra,Jig,Two-step,Bolero,Merengue,Bachata,Zumba,Krumping,Voguing,Hustle|Clogging
Name a kind of sandwich|Grilled cheese,Peanut butter and jelly/PB and J/PBJ,Ham,Turkey,BLT|Club,Sub,Tuna,Egg salad,Chicken,Hamburger,Hot dog|Reuben,Philly cheesesteak/Cheesesteak,Sloppy Joe,Panini,Wrap,Meatball sub,Pulled pork,Donair,Monte Cristo|Cuban,Banh mi,Gyro,Po boy,French dip,Croque monsieur,Montreal smoked meat/Smoked meat,Shawarma,Falafel,Patty melt,Cucumber sandwich,Lobster roll,Fluffernutter,Torta,Katsu sando|Muffuletta
Name something with wheels|Car,Bike/Bicycle,Truck,Bus,Skateboard|Wagon,Stroller,Wheelchair,Motorcycle,Shopping cart,Train,Scooter|Roller skates,Wheelbarrow,Tractor,Office chair,Suitcase,Lawn mower,Go-kart,Trailer,Tricycle,Airplane/Plane|Rollerblades,Dolly,Unicycle,Segway,Zamboni,Forklift,Hand truck,Rickshaw,Roller coaster,Hospital bed,Mobile home,Tank,Vacuum,Barbecue|Chariot
Name something cold|Ice,Snow,Freezer,Ice cream,Winter|Fridge,Popsicle,Igloo,Antarctica,Ice cube,Iceberg,Glacier|Slushie,Hail,Frost,North Pole,Snowman,Polar bear,Icicle,Arctic,Cold drink,Frozen yogurt|Liquid nitrogen,Dry ice,Permafrost,Tundra,Blizzard,Gelato,Sorbet,Pluto,Space,Ice rink,Penguin,Cooler,Ice pack,Brain freeze|Absolute zero
Name a type of weather|Rain,Snow,Sun/Sunny,Wind/Windy|Hail,Fog,Thunderstorm/Storm,Cloudy/Clouds,Tornado|Sleet,Hurricane,Blizzard,Drizzle,Frost,Lightning|Freezing rain,Chinook,Graupel,Monsoon,Derecho,Whiteout,Haboob,Ice fog,Squall|Virga
Name a kind of fish|Salmon,Tuna,Goldfish,Trout,Shark|Cod,Bass,Catfish,Halibut,Pike|Tilapia,Walleye/Pickerel,Sardine,Mackerel,Perch,Swordfish,Clownfish,Carp|Sturgeon,Grayling,Barracuda,Anchovy,Haddock,Snapper,Grouper,Mahi mahi,Goby,Arapaima,Lamprey|Coelacanth
Name a kind of cookie|Chocolate chip,Oatmeal raisin/Oatmeal,Sugar cookie/Sugar,Oreo|Peanut butter,Snickerdoodle,Gingerbread,Shortbread|Macaron,Fortune cookie,Biscotti,Fig Newton,Molasses,Thumbprint,Snowball|Madeleine,Florentine,Pizzelle,Speculoos,Nanaimo bar,Alfajor,Linzer,Rugelach|Lebkuchen
Name a breakfast cereal|Cheerios,Frosted Flakes,Lucky Charms,Corn Flakes|Froot Loops/Fruit Loops,Rice Krispies,Cinnamon Toast Crunch,Honey Nut Cheerios,Raisin Bran,Special K|Cap'n Crunch/Captain Crunch,Cocoa Puffs,Shreddies,Shredded Wheat,Mini-Wheats,Trix,Apple Jacks,Corn Pops,Fruity Pebbles|Life,Kix,Golden Grahams,Alpha-Bits,Muesli,Granola,Count Chocula,Reese's Puffs/Reeses Puffs,Honeycomb|Grape-Nuts
Name a Broadway musical|Hamilton,Wicked,The Lion King/Lion King,Cats|Les Miserables,Phantom of the Opera/Phantom,Grease,Annie,Mamma Mia|Chicago,Rent,Hairspray,Matilda,Frozen,Aladdin,The Sound of Music/Sound of Music,Mary Poppins|Oklahoma,Cabaret,Evita,Dear Evan Hansen,Come From Away,Six,Beetlejuice,Into the Woods,Newsies,Sweeney Todd,Hadestown,Kinky Boots,West Side Story|Starlight Express
Name a type of shoe|Sneakers/Running shoes,Boots,Sandals,Flip flops|High heels/Heels,Slippers,Crocs,Cleats,Loafers|Moccasins,Clogs,Rain boots/Rubber boots,Skates,Ballet flats,Wedges,Oxfords|Espadrilles,Mukluks,Brogues,Mary Janes,Stilettos,Platforms,Waders,Huaraches,Geta|Sabots
Name something in a bathroom|Toilet,Sink,Shower,Bathtub/Tub|Towel,Toothbrush,Mirror,Soap,Toilet paper|Shampoo,Toothpaste,Bath mat,Plunger,Scale,Hair dryer,Faucet|Loofah,Bidet,Q-tips/Cotton swabs,Medicine cabinet,Shower curtain,Floss,Razor,Towel rack|Pumice stone
Name a famous scientist|Einstein,Newton,Marie Curie/Curie,Edison|Darwin,Galileo,Tesla,Stephen Hawking/Hawking|Copernicus,Pasteur,Mendel,Bill Nye,Neil deGrasse Tyson/Tyson,Alexander Graham Bell/Bell,Ada Lovelace/Lovelace,Jane Goodall/Goodall|Banting,Rosalind Franklin,Kepler,Faraday,Turing,Feynman,Lavoisier,Archimedes,Mendeleev,Rutherford,Bohr,Hubble,Carl Sagan/Sagan,Euclid|Lise Meitner/Meitner
Name something in space|Sun,Moon,Stars,Planets|Comet,Asteroid,Galaxy,Black hole,Satellite|Meteor,Nebula,Milky Way,Space station/ISS,Rocket,Astronaut,Supernova|Quasar,Pulsar,Neutron star,Dwarf planet,Kuiper belt,Oort cloud,Exoplanet,Red giant,White dwarf,Magnetar,Hubble|Blazar
Name a famous Canadian|Wayne Gretzky/Gretzky,Justin Bieber/Bieber,Drake,Celine Dion|Ryan Reynolds,Terry Fox,Shania Twain,Michael J Fox,Jim Carrey,Connor McDavid/McDavid|Sidney Crosby/Crosby,The Weeknd/Weeknd,Avril Lavigne,Seth Rogen,Ryan Gosling,Alanis Morissette,Margaret Atwood/Atwood|Chris Hadfield/Hadfield,David Suzuki/Suzuki,Tommy Douglas,Neil Young,Joni Mitchell,Leonard Cohen,Rick Mercer,Catherine O'Hara,Eugene Levy,Mike Myers,Martin Short,Hayley Wickenheiser/Wickenheiser|Roberta Bondar/Bondar
Name a Canadian food|Poutine,Maple syrup,Butter tarts/Butter tart,Nanaimo bars/Nanaimo bar|Ketchup chips,Caesar,Beavertails/Beavertail,Timbits/Tim Bits,Peameal bacon/Back bacon|Montreal bagel,Smoked meat,Tourtiere,Bannock,Split pea soup,Ginger beef,Donair,Saskatoon pie|Pouding chomeur,Figgy duff,Jiggs dinner,Fiddleheads,Sugar pie,Cod tongues,Flipper pie,Persians,Bumbleberry pie|Toutons
Name a famous singer or band|Taylor Swift,The Beatles/Beatles,Drake,Michael Jackson|Elvis,Queen,Beyonce,Ed Sheeran,Adele,BTS|Coldplay,Rolling Stones,Billie Eilish,Bruno Mars,Ariana Grande,Nirvana,ABBA,Metallica|Rush,The Tragically Hip/Tragically Hip,Nickelback,Arcade Fire,Fleetwood Mac,Led Zeppelin,Radiohead,Prince,Bob Dylan,Johnny Cash,Dolly Parton|Stompin' Tom/Stompin Tom Connors
Name a sea creature with a shell|Crab,Clam,Snail,Turtle|Lobster,Oyster,Shrimp,Mussel,Scallop|Hermit crab,Sea urchin,Conch,Barnacle,Nautilus,Abalone|Whelk,Cowrie,Limpet,Chiton,Periwinkle,Cockle,Horseshoe crab|Argonaut
Name a hockey word|Goal,Puck,Stick,Penalty|Hat trick,Power play,Slapshot,Offside,Icing,Faceoff|Wrist shot,Penalty box/Sin bin,Zamboni,Breakaway,Shutout,Overtime,Assist,Crease|Five hole,Deke,Gordie Howe hat trick,Spin-o-rama/Spinorama,Hip check,Top shelf,Michigan,Dangle,Biscuit,Barn,Apple|Saucer pass
Name something in a classroom|Desk,Chair,Whiteboard,Teacher|Pencil,Books,Backpack,Clock,Computer,Chalkboard|Globe,Map,Ruler,Eraser,Scissors,Glue,Projector,Calculator|Pencil sharpener,Stapler,Bulletin board,Smartboard,Cubby,Hole punch,Easel,Flag,Fire alarm|Abacus
Name a kind of candy (not a chocolate bar)|Gummy bears,Skittles,Lollipop,Jelly beans|Sour Patch Kids,Starburst,Twizzlers/Licorice,Nerds,Cotton candy|Jawbreaker,Candy cane,Gumdrops,Pop Rocks,Rockets,Fuzzy peaches,Swedish Fish,Tootsie Roll,Ring Pop|Maple taffy/Maple candy,Turkish delight,Rock candy,Pez,Fudge,Toffee,Caramel,Marshmallow,Mike and Ike,Runts,Salt water taffy,Sponge toffee,Halva|Marzipan
Name a kind of soup|Chicken noodle,Tomato,Vegetable,Clam chowder/Chowder|Minestrone,French onion,Broccoli cheddar,Split pea,Beef barley|Pho,Ramen,Miso,Lentil,Butternut squash,Wonton,Borscht,Gazpacho|Bisque,Gumbo,Matzo ball,Tom yum,Hot and sour,Egg drop,Avgolemono,Mulligatawny,Pozole,Laksa,Vichyssoise,Cock-a-leekie|Bouillabaisse
Name a farm crop|Corn,Wheat,Potatoes,Soybeans|Canola,Barley,Oats,Rice,Hay|Sugar beets,Peas,Lentils,Sunflowers,Cotton,Alfalfa,Rye,Flax|Sorghum,Mustard,Quinoa,Hemp,Buckwheat,Millet,Chickpeas,Tobacco,Hops,Camelina|Triticale
Name a type of boat|Canoe,Sailboat,Kayak,Ship|Yacht,Ferry,Rowboat,Speedboat,Submarine,Cruise ship|Pontoon,Tugboat,Raft,Paddleboard,Gondola,Catamaran,Barge,Jet ski|Junk,Dhow,Trireme,Schooner,Dinghy,Houseboat,Hovercraft,Icebreaker,Trawler,Clipper,Galleon,Umiak|Coracle
Name a famous landmark|Eiffel Tower,Statue of Liberty,Great Wall of China/Great Wall,Pyramids|CN Tower,Big Ben,Taj Mahal,Colosseum,Niagara Falls,Grand Canyon|Stonehenge,Mount Rushmore,Golden Gate Bridge,Sydney Opera House,Machu Picchu,Leaning Tower of Pisa/Leaning Tower,Christ the Redeemer|Petra,Angkor Wat,Chichen Itza,Acropolis,Parthenon,Burj Khalifa,Sagrada Familia,Neuschwanstein,Hagia Sophia,Moai/Easter Island,Banff Springs,Peggy's Cove/Peggys Cove|Great Zimbabwe
Name an animal from Australia|Kangaroo,Koala,Crocodile,Emu|Wombat,Platypus,Dingo,Kookaburra,Tasmanian devil|Wallaby,Echidna,Quokka,Cockatoo,Cassowary,Funnel web spider,Box jellyfish,Thorny devil|Bilby,Numbat,Sugar glider,Quoll,Bandicoot,Frilled lizard,Taipan,Lyrebird,Possum,Galah,Dugong|Potoroo
Name an animal from Africa|Lion,Elephant,Giraffe,Zebra|Hippo,Rhino,Cheetah,Gorilla,Leopard,Crocodile|Hyena,Meerkat,Warthog,Chimpanzee,Baboon,Ostrich,Wildebeest,Flamingo|Okapi,Aardvark,Pangolin,Bonobo,Impala,Gazelle,Kudu,Springbok,Mandrill,Lemur,Secretary bird,Fennec fox,Jackal,Caracal|Aye-aye
Name a cartoon character|Mickey Mouse,SpongeBob,Bugs Bunny,Homer Simpson/Homer|Scooby-Doo/Scooby,Bart Simpson/Bart,Tom,Jerry,Pikachu,Peppa Pig,Bluey|Garfield,Snoopy,Charlie Brown,Daffy Duck,Donald Duck,Goofy,Dora,Shrek,Patrick,Fred Flintstone|Johnny Bravo,Courage,Dexter,Ren,Stimpy,Rocko,Arthur,Caillou,Franklin,Inspector Gadget,Marge,Woody Woodpecker,Popeye,Betty Boop,Yogi Bear,Top Cat|Felix the Cat
Name a Lego theme|Star Wars,City,Technic,Friends|Ninjago,Harry Potter,Creator,Marvel,Minecraft,Duplo|Architecture,Ideas,Disney,Jurassic World,Speed Champions,Batman,Super Mario|Bionicle,Chima,Castle,Pirates,Space,Hidden Side,Vidiyo,Monkie Kid,Dreamzzz,Elves,Exo-Force|Galidor
Name a Minecraft mob|Creeper,Zombie,Skeleton,Enderman|Spider,Pig,Cow,Villager,Sheep,Chicken|Wolf,Iron Golem,Blaze,Ghast,Slime,Witch,Wither,Ender Dragon,Axolotl,Bee|Piglin,Phantom,Allay,Warden,Shulker,Strider,Hoglin,Guardian,Evoker,Vex,Pillager,Ravager,Sniffer,Armadillo,Breeze|Zoglin
Name a fairy tale|Cinderella,Snow White,Little Red Riding Hood/Red Riding Hood,Goldilocks|Sleeping Beauty,Hansel and Gretel,Jack and the Beanstalk,Rapunzel,Three Little Pigs,Beauty and the Beast|Rumpelstiltskin,The Little Mermaid/Little Mermaid,Pinocchio,The Frog Prince/Frog Prince,Thumbelina,The Ugly Duckling/Ugly Duckling,Puss in Boots,Gingerbread Man|The Princess and the Pea/Princess and the Pea,The Elves and the Shoemaker,The Snow Queen/Snow Queen,Bluebeard,Tom Thumb,The Twelve Dancing Princesses,The Emperor's New Clothes/Emperors New Clothes,Three Billy Goats Gruff/Billy Goats Gruff,The Steadfast Tin Soldier|The Goose Girl/Goose Girl
Name something round|Ball,Wheel,Sun,Coin|Pizza,Clock,Plate,Orange,Moon,Donut|Globe,Button,Ring,Bubble,Cookie,Tire,Frisbee,Hula hoop|Pearl,Marble,Lens,Wreath,Bagel,Manhole cover,Gumball,Porthole,CD,Halo,Tortilla,Hockey puck/Puck|Iris
Name something hot|Sun,Fire,Lava,Oven|Coffee,Stove,Desert,Soup,Volcano|Hot sauce,Sauna,Hot tub,Jalapeno,Kettle,Iron,Candle,Toaster,Summer|Magma,Venus,Habanero,Ghost pepper,Kiln,Forge,Blowtorch,Geyser,Hot spring,Furnace,Solar flare|Carolina Reaper
Name a way to cook food|Bake,Fry,Boil,Grill|Roast,Microwave,Steam,Barbecue/BBQ,Toast|Saute,Broil,Poach,Simmer,Deep fry,Smoke,Stir fry,Air fry|Braise,Blanch,Sear,Flambe,Sous vide,Pressure cook,Confit,Caramelize,Stew,Coddle,Cure,Pickle,Ferment|En papillote
Name a kind of berry|Strawberry,Blueberry,Raspberry|Blackberry,Cranberry|Gooseberry,Huckleberry,Boysenberry,Elderberry,Saskatoon/Saskatoon berry,Mulberry,Lingonberry,Currant,Acai,Goji,Loganberry|Cloudberry,Salmonberry,Thimbleberry,Bunchberry,Bearberry,Juniper berry,Dewberry,Bilberry,Marionberry,Haskap|Partridgeberry
Name a Summer Olympic sport|Swimming,Track/Athletics,Gymnastics,Basketball|Soccer,Volleyball,Tennis,Boxing,Diving,Cycling|Rowing,Wrestling,Fencing,Archery,Judo,Weightlifting,Beach volleyball,Skateboarding,Surfing|Badminton,Table tennis,Handball,Water polo,Taekwondo,Canoe,Triathlon,Modern pentathlon,Breaking,Sport climbing,Equestrian,Field hockey,Trampoline,Sailing,Golf,Rugby|Artistic swimming
Name something you plug in|TV,Phone charger/Charger,Lamp,Computer|Toaster,Fridge,Microwave,Kettle,Vacuum,Hair dryer|Blender,Fan,Printer,Router,Game console,Christmas lights,Washing machine,Block heater|Space heater,Humidifier,Electric car/EV,Curling iron,Slow cooker/Crock pot,Aquarium,Sump pump,Night light,Waffle iron,Air fryer|Lava lamp
Name a houseplant|Cactus,Aloe,Snake plant,Fern|Spider plant,Pothos,Peace lily,Orchid,Succulent,Monstera|Rubber plant,Jade plant,Fiddle leaf fig,Ficus,Philodendron,ZZ plant,Bamboo,Money tree|Calathea,Bird of paradise,String of pearls,Air plant,Venus flytrap,Croton,Dieffenbachia,Pilea,Hoya,Begonia,African violet,Bromeliad,Christmas cactus|Staghorn fern
Name a constellation|Big Dipper,Orion,Little Dipper|Ursa Major,Cassiopeia,Leo,Scorpius/Scorpio|Gemini,Taurus,Andromeda,Pegasus,Draco,Cygnus,Aries,Sagittarius,Ursa Minor|Perseus,Lyra,Aquila,Hercules,Cepheus,Canis Major,Pisces,Virgo,Libra,Capricornus/Capricorn,Aquarius,Cancer,Bootes,Corona Borealis,Southern Cross/Crux|Camelopardalis
Name a famous ship|Titanic,Mayflower,Noah's Ark/Noahs Ark/Ark|Bluenose,Black Pearl,Santa Maria,Enterprise|Lusitania,Queen Mary,Edmund Fitzgerald,Bismarck,Nina,Pinta,Endeavour,Beagle,Victory|Mary Rose,Vasa,Cutty Sark,Erebus,Terror,Bounty,Golden Hind,Argo,Kon-Tiki,Nautilus|St Roch/Saint Roch
Name something in a hospital|Doctor,Nurse,Bed,Ambulance|Wheelchair,Stethoscope,X-ray,Needle,Bandage|Gown,Stretcher,IV,Cast,Crutches,Thermometer,Surgeon,Waiting room|Defibrillator,MRI,Scalpel,Gurney,Bedpan,Ventilator,Pulse oximeter,Catheter,Splint,Sling,Tongue depressor|Sphygmomanometer
Name a tech company|Apple,Google,Microsoft,Samsung|Amazon,Dell,HP,Sony,Nintendo,Lenovo|Intel,IBM,Asus,Acer,Meta/Facebook,Tesla,Nvidia,LG,Logitech|BlackBerry,Nortel,Shopify,Razer,Toshiba,Panasonic,Huawei,Xiaomi,Raspberry Pi,Corsair,Garmin|Commodore
Name an ice cream flavour|Chocolate,Vanilla,Strawberry,Cookies and cream|Mint chocolate chip/Mint chip,Cookie dough,Rocky road,Neapolitan,Butter pecan|Pistachio,Moose tracks,Bubble gum,Tiger tail,Rum raisin,Coffee,Superman,Maple walnut,Salted caramel|Spumoni,Black sesame,Ube,Green tea/Matcha,Lavender,Licorice,Tutti frutti,Birthday cake,Stracciatella,Dulce de leche|Rhubarb
Name a potato dish|French fries/Fries,Mashed potatoes/Mashed,Baked potato,Chips|Hash browns,Poutine,Potato salad,Tater tots,Scalloped potatoes|Wedges,Home fries,Roasted potatoes,Potato skins,Perogies/Pierogi,Latkes,Gnocchi,Twice baked|Rosti,Colcannon,Boxty,Aloo gobi,Duchess potatoes,Hasselback,Pommes Anna,Patatas bravas,Tartiflette,Dauphinoise,Shepherd's pie/Shepherds pie|Aligot
Name a kind of bear|Grizzly,Polar,Black,Brown|Panda,Kodiak|Sun bear,Spirit bear/Kermode,Sloth bear|Spectacled,Moon bear/Asiatic black bear,Cinnamon bear,Glacier bear,Cave bear|Pizzly/Grolar
Name a kind of shark|Great white,Hammerhead,Tiger shark,Whale shark|Bull shark,Mako,Nurse shark,Blue shark,Basking shark|Lemon shark,Thresher,Megalodon,Blacktip,Reef shark,Sand tiger,Greenland shark|Goblin shark,Frilled shark,Cookiecutter,Wobbegong,Angel shark,Bonnethead,Dogfish,Sixgill,Megamouth,Porbeagle,Leopard shark,Oceanic whitetip,Sawshark|Epaulette shark
Name something purple|Grape,Eggplant,Barney,Lavender|Plum,Violet,Amethyst,Lilac,Thanos|Grimace,Beet,Purple cabbage/Red cabbage,Blackberry,Prince|Ube,Acai,Wisteria,Mangosteen,Jacaranda,Twilight Sparkle,Purple martin|Fluorite
Name something green|Grass,Frog,Leaf/Leaves,Tree|Broccoli,Lime,Shrek,Kermit,Cucumber,Money|Emerald,Hulk,Peas,Lettuce,Pickle,Avocado,Grinch,Celery,Statue of Liberty|Jade,Kiwi,Moss,Algae,Pistachio,Northern lights,Yoda,Oscar the Grouch,Green Lantern,Chlorophyll,Lily pad,Clover,Mint,Luigi|Malachite
Name something red|Apple,Fire truck,Stop sign,Strawberry|Tomato,Cherry,Blood,Rose,Canadian flag/Maple leaf,Ketchup|Lobster,Ladybug,Cardinal,Mars,Elmo,Clifford,Santa,Brick,Heart|Ruby,Lava,Chili,Radish,Poppy,Cranberry,Beet,Red panda,Mailbox,Rudolph's nose/Rudolphs nose,Stop light|Vermilion
Name a kind of hat|Baseball cap/Cap,Toque/Beanie,Cowboy hat,Top hat|Sombrero,Fedora,Helmet,Sun hat,Bucket hat,Crown|Beret,Bowler,Visor,Hard hat,Chef hat,Party hat,Graduation cap,Tiara|Fez,Stetson,Panama,Trilby,Deerstalker,Pith helmet,Turban,Balaclava,Bonnet,Busby,Tam,Ushanka,Boater,Fascinator|Mitre
Name a country in North or Central America|Canada,USA/United States,Mexico|Cuba,Jamaica,Costa Rica,Panama|Guatemala,Honduras,Nicaragua,El Salvador,Belize,Haiti,Dominican Republic,Bahamas,Barbados,Trinidad and Tobago/Trinidad|Grenada,Dominica,Saint Lucia/St Lucia,Antigua and Barbuda/Antigua,Saint Kitts and Nevis/St Kitts|Saint Vincent and the Grenadines/St Vincent/Saint Vincent
Name a bird of prey|Eagle,Hawk,Owl,Falcon|Bald eagle,Vulture,Osprey,Condor,Kestrel|Harrier,Golden eagle,Red-tailed hawk,Snowy owl,Peregrine falcon,Barn owl,Kite,Buzzard|Gyrfalcon,Merlin,Goshawk,Harpy eagle,Secretary bird,Caracara,Lammergeier,Sparrowhawk,Burrowing owl,Great grey owl,Ferruginous hawk|Bateleur
Name a capital of a Canadian province or territory|Edmonton,Toronto,Victoria|Quebec City/Quebec,Winnipeg,Regina,Halifax|Fredericton,St John's/St Johns/Saint Johns,Charlottetown|Whitehorse,Yellowknife|Iqaluit
Name a famous athlete|Wayne Gretzky/Gretzky,Michael Jordan/Jordan,LeBron James/LeBron,Lionel Messi/Messi|Cristiano Ronaldo/Ronaldo,Tom Brady,Serena Williams,Connor McDavid/McDavid,Usain Bolt,Sidney Crosby/Crosby,Shohei Ohtani/Ohtani|Simone Biles,Tiger Woods,Muhammad Ali,Babe Ruth,Michael Phelps,Steph Curry/Curry,Patrick Mahomes/Mahomes,Alex Ovechkin/Ovechkin|Donovan Bailey,Clara Hughes,Penny Oleksiak,Andre De Grasse,Christine Sinclair,Hayley Wickenheiser,Bobby Orr,Gordie Howe,Mario Lemieux,Steve Nash,Larry Walker,Jackie Robinson,Pele,Nadia Comaneci,Jesse Owens|Silken Laumann
Name a rock or mineral|Granite,Marble,Diamond,Quartz|Limestone,Sandstone,Gold,Obsidian,Lava rock,Coal|Slate,Basalt,Shale,Pumice,Gypsum,Talc,Flint,Mica,Graphite|Gneiss,Schist,Feldspar,Pyrite,Fluorite,Galena,Hematite,Magnetite,Calcite,Dolomite,Chert,Conglomerate,Ammolite,Soapstone|Kimberlite
Name something at a birthday party|Cake,Balloons,Presents,Candles|Ice cream,Party hats,Games,Pinata,Cupcakes,Friends|Streamers,Goody bags,Pizza,Card,Bouncy castle,Confetti,Clown,Magician|Noisemaker/Party blower,Musical chairs,Face painting,Pin the tail on the donkey,Wrapping paper,Banner,Sparklers,Kazoo,Ice cream cake,Loot bag|Bubble machine
Name a kind of fabric|Cotton,Wool,Silk,Denim|Leather,Polyester,Fleece,Velvet,Nylon,Flannel|Linen,Satin,Spandex/Lycra,Corduroy,Cashmere,Suede,Lace,Tweed,Felt|Chiffon,Tulle,Muslin,Gingham,Taffeta,Organza,Seersucker,Chambray,Jersey,Burlap,Canvas,Gore-Tex,Merino,Mohair,Chenille|Bombazine
Name a math word|Plus,Minus,Add,Number|Fraction,Divide,Multiply,Equal,Zero,Percent|Decimal,Angle,Graph,Algebra,Geometry,Square root,Pi,Triangle,Average|Integer,Exponent,Hypotenuse,Polygon,Prime,Factor,Quotient,Denominator,Numerator,Radius,Diameter,Vertex,Tangent,Logarithm,Matrix,Infinity|Googolplex
Name a kind or brand of chocolate|Milk,Dark,White|Hot chocolate,Truffle,Chocolate chips,Fudge,Cadbury,Hershey's/Hersheys|Bittersweet,Semi-sweet,Cocoa,Praline,Ganache,Kinder,Lindt,Toblerone,Laura Secord|Gianduja,Couverture,Nibs,Mexican chocolate,Callebaut,Godiva,Purdys,Rogers,Ferrero Rocher,Ghirardelli|Ruby
Name a Disney character|Mickey Mouse/Mickey,Elsa,Minnie Mouse/Minnie,Donald Duck/Donald|Goofy,Simba,Ariel,Stitch,Moana,Olaf,Cinderella|Belle,Aladdin,Jasmine,Pluto,Rapunzel,Mulan,Buzz Lightyear,Woody,Pocahontas,Tinker Bell,Dumbo,Bambi|Tiana,Mirabel,Maui,Baymax,Ursula,Scar,Jafar,Maleficent,Cruella,Pumbaa,Timon,Sebastian,Flounder,Hades,Megara,Kuzco,Lilo,Vanellope,Raya,Asha,Bruno|Chernabog
Name an Olympic host city|London,Paris,Tokyo,Beijing|Vancouver,Calgary,Los Angeles,Montreal,Sydney,Rio de Janeiro/Rio,Athens|Barcelona,Atlanta,Sochi,Salt Lake City,Turin/Torino,Lillehammer,Nagano,Seoul,Moscow,PyeongChang,Milan|Sarajevo,Lake Placid,Innsbruck,Squaw Valley,Albertville,Grenoble,Sapporo,Cortina,Helsinki,Melbourne,Mexico City,Munich,Stockholm,Amsterdam,Antwerp,Garmisch|St Moritz/Saint Moritz
Name an extinct animal|Dinosaur,Woolly mammoth/Mammoth,Dodo,Sabre-tooth tiger/Saber tooth tiger/Sabertooth|T-Rex,Mastodon,Passenger pigeon,Megalodon,Tasmanian tiger/Thylacine|Great auk,Quagga,Moa,Giant sloth/Ground sloth,Irish elk,Woolly rhino,Steller's sea cow/Stellers sea cow,Pterodactyl|Aurochs,Glyptodon,Elephant bird,Baiji,Golden toad,Pyrenean ibex,Haast's eagle/Haasts eagle,Terror bird,Dire wolf,Short-faced bear,Carolina parakeet|Heath hen
Name a famous river|Nile,Amazon,Mississippi|Thames,St Lawrence/Saint Lawrence,Bow,North Saskatchewan,Colorado,Fraser,Danube,Ganges|Yangtze,Rhine,Mackenzie,Yukon,Rio Grande,Seine,Tigris,Euphrates,Mekong,Volga,Columbia,Hudson,Niagara|Orinoco,Zambezi,Congo,Indus,Murray,Ob,Yenisei,Irrawaddy,Athabasca,Peace,Red River,Ottawa River,Thompson,Churchill,Loire,Tiber|Lena
Name a mountain or mountain range|Mount Everest/Everest,Rocky Mountains/Rockies,Kilimanjaro,Mount Fuji/Fuji|Matterhorn,K2,Mount Rainier/Rainier,Denali,Alps,Himalayas,Andes|Mont Blanc,Mount Robson,Mount Logan,Mount St Helens,Olympus,Vesuvius,Sinai,Ben Nevis,Mount Kenya,Appalachians|Aconcagua,Annapurna,Kangchenjunga,Eiger,Elbrus,Table Mountain,Mount Assiniboine,Mount Rundle,Cascade Mountain,Ha Ling,Mount Temple,Mount Cook/Aoraki,Mauna Kea,Popocatepetl|Lhotse
Name a kind of pie|Apple,Pumpkin,Cherry,Blueberry|Pecan,Lemon meringue,Key lime,Banana cream,Strawberry rhubarb,Chicken pot pie/Pot pie|Coconut cream,Chocolate cream,Peach,Mince,Sweet potato,Shepherd's pie/Shepherds pie,Saskatoon,Raspberry,Tourtiere|Shoofly,Chess pie,Sugar pie,Grasshopper,Bumbleberry,Mud pie,Banoffee,Steak and kidney,Cottage pie,Gooseberry|Stargazy pie
Name a planet or moon from Star Wars|Tatooine,Hoth,Endor,Naboo|Coruscant,Dagobah,Alderaan,Mustafar,Kashyyyk|Jakku,Kamino,Geonosis,Bespin/Cloud City,Yavin,Scarif,Mandalore,Exegol,Lothal|Crait,Jedha,Ahch-To,Ilum,Dathomir,Ryloth,Utapau,Felucia,Mygeeto,Batuu,Corellia,Nevarro,Sorgan,Tython,Mon Cala|Polis Massa
Name a Simpsons character|Homer,Bart,Marge,Lisa|Maggie,Mr Burns/Burns,Ned Flanders/Flanders,Milhouse,Krusty,Moe,Apu|Smithers,Ralph,Nelson,Chief Wiggum/Wiggum,Barney,Grampa/Abe,Sideshow Bob,Patty,Selma,Comic Book Guy,Principal Skinner/Skinner|Otto,Lenny,Carl,Groundskeeper Willie/Willie,Edna Krabappel/Krabappel,Martin,Hans Moleman/Moleman,Kang,Kodos,Disco Stu,Troy McClure,Professor Frink/Frink,Dr Hibbert,Santa's Little Helper,Snowball,Duffman,Cletus|Gil
Name a Bluey character|Bluey,Bingo,Bandit,Chilli|Muffin,Socks,Nana,Stripe,Trixie,Mackenzie|Rusty,Indy,Chloe,Calypso,Lucky,Coco,Snickers,Judo,Honey,Winton|Uncle Rad/Rad,Frisky,Pom Pom,Jack,Lila,Missy,Unicorse,Bob,Chris,Pat,Brandy,Bentley|Wendy
Name a song from a Disney movie|Let It Go,Hakuna Matata,Under the Sea,A Whole New World|How Far I'll Go/How Far Ill Go,Circle of Life,You're Welcome/Youre Welcome,Be Our Guest,We Don't Talk About Bruno/We Dont Talk About Bruno,Into the Unknown|Part of Your World,Colors of the Wind,Reflection,Beauty and the Beast,You've Got a Friend in Me/Youve Got a Friend in Me,Can You Feel the Love Tonight,Friend Like Me,Bibbidi-Bobbidi-Boo,When You Wish Upon a Star,Do You Want to Build a Snowman|Kiss the Girl,Poor Unfortunate Souls,Prince Ali,Gaston,I'll Make a Man Out of You/Ill Make a Man Out of You,Surface Pressure,Shiny,Almost There,Go the Distance,Zero to Hero,Bare Necessities,Supercalifragilisticexpialidocious,Heigh-Ho,I See the Light,Mother Knows Best,For the First Time in Forever,This Wish|Oo-De-Lally
Name a winter activity|Skiing,Skating,Sledding/Tobogganing,Building a snowman/Snowman|Snowboarding,Hockey,Snowball fight,Snowshoeing,Ice fishing|Curling,Cross-country skiing,Snowmobiling,Snow angels,Snow fort/Igloo,Shoveling/Shovelling,Tubing|Dog sledding,Fat biking,Ice climbing,Skijoring,Ringette,Broomball,Pond hockey,Ice sculpting,Polar bear swim/Polar plunge,Biathlon,Backcountry skiing,Luge,Bobsled|Ice canoeing
Name a summer activity|Swimming,Camping,Biking,Beach|Fishing,Hiking,Barbecue/BBQ,Picnic,Water park,Baseball|Canoeing,Kayaking,Golf,Tennis,Road trip,Sprinklers,Fireworks,Gardening,Paddleboarding|Wakeboarding,Waterskiing,Tubing,Stampede,Cliff jumping,Geocaching,Lawn bowling,Disc golf,Horseshoes,Bocce,Spikeball,Slip and slide,Rodeo,Berry picking|Ladderball
Name a part of a car|Wheel,Tire,Engine,Steering wheel|Seat,Door,Windshield,Brakes,Trunk,Battery,Horn|Mirror,Bumper,Hood,Headlights,Seatbelt,Gas tank,Muffler,Wipers/Windshield wipers,Radio|Alternator,Transmission,Radiator,Carburetor,Spark plug,Axle,Exhaust,Dashboard,Odometer,Speedometer,Glovebox,Airbag,Block heater,Catalytic converter,Fan belt,Piston,Clutch|Differential
Name a feeling|Happy,Sad,Angry/Mad,Scared|Excited,Surprised,Nervous,Bored,Love,Jealous|Disgust,Embarrassed,Proud,Lonely,Calm,Anxious,Grumpy,Joy,Fear,Shy|Envy,Ennui,Nostalgia,Awe,Contempt,Gratitude,Guilt,Shame,Hope,Frustrated,Melancholy,Euphoria,Elation|Schadenfreude
Name something in a garage|Car,Tools,Bike,Lawn mower|Shovel,Workbench,Ladder,Garbage can,Rake,Snow blower,Toolbox|Freezer,Hose,Wheelbarrow,Paint,Recycling bin,Hammer,Garden tools,Tires,Car jack|Shop vac,Pegboard,Drill press,Air compressor,Creeper,Jumper cables,Oil pan,Vise,Gas can,Weed whacker,Leaf blower,Chest freezer|Beer fridge
Name a kind of tea|Green,Black,Herbal,Iced tea|Chamomile,Earl Grey,Peppermint/Mint,Chai,Bubble tea|Oolong,Matcha,Rooibos,Lemon,Jasmine,English Breakfast,Ginger,Hibiscus|Darjeeling,Assam,Lapsang souchong,White,Pu-erh,Sencha,Genmaicha,Yerba mate,Labrador tea,Rose hip,Lady Grey,Barley tea,Kombucha|Gyokuro
Name something with a screen|TV,Phone,Computer,Tablet|Laptop,iPad,Smartwatch/Watch,Nintendo Switch/Switch,Monitor|ATM,Microwave,Calculator,GPS,Camera,E-reader/Kindle,Car dashboard|Thermostat,Fridge,Treadmill,Self checkout,Jumbotron,Digital frame,Oscilloscope,Kiosk,Smart doorbell,Ultrasound,Gas pump,Elevator,Wall calendar|Tamagotchi
Name a vegetable that grows underground|Potato,Carrot,Onion,Garlic|Beet,Radish,Sweet potato,Turnip|Parsnip,Ginger,Rutabaga,Yam,Shallot,Horseradish,Peanut,Celeriac|Jicama,Daikon,Taro,Cassava,Jerusalem artichoke/Sunchoke,Burdock,Salsify,Lotus root,Water chestnut,Turmeric,Wasabi|Oca
Name a kind of cake|Chocolate,Birthday,Cheesecake,Carrot|Vanilla,Red velvet,Ice cream cake,Cupcake,Angel food,Pound cake|Black Forest,Lemon,Coffee cake,Funfetti,Tiramisu,Fruitcake,Pineapple upside down/Upside down,Bundt,Lava cake|Tres leches,Opera,Battenberg,Victoria sponge,Sachertorte,Baked Alaska,Hummingbird,Dobos,Swiss roll,Chiffon,Genoise,Mille crepe,Boston cream,Yule log|Prinzregententorte
Name something on a farm (not an animal)|Barn,Tractor,Hay,Fence|Silo,Combine,Scarecrow,Field,Farmer,Pickup truck|Plow,Grain bin,Windmill,Chicken coop,Trough,Pitchfork,Corral,Stable,Seeder|Swather,Baler,Auger,Granary,Harrow,Cultivator,Quonset,Dugout,Shelterbelt,Water tower,Feedlot,Cattle guard|Stook
Name something pirates have|Ship,Treasure,Parrot,Eye patch|Sword,Hook,Map,Jolly Roger/Flag,Cannon,Plank|Peg leg,Compass,Telescope,Captain,Anchor,Gold,Island,Skull and crossbones|Doubloon,Cutlass,Galleon,Crow's nest/Crows nest,Mutiny,Buccaneer,Scurvy,Booty,Grog,Spyglass,Hardtack,Davy Jones|Pieces of eight/Piece of eight
Name a kind of cloud|Cumulus,Cirrus|Stratus,Nimbus,Cumulonimbus,Fog,Storm cloud/Thunderhead|Altostratus,Altocumulus,Cirrostratus,Cirrocumulus,Nimbostratus,Stratocumulus,Funnel cloud,Chinook arch|Mammatus,Lenticular,Shelf cloud,Wall cloud,Noctilucent,Contrail,Pileus,Asperitas,Kelvin-Helmholtz,Pyrocumulus|Fallstreak hole
Name a Pokemon type|Fire,Water,Grass,Electric|Psychic,Normal,Flying,Ice,Fighting,Poison|Ground,Rock,Bug,Ghost,Dragon,Dark,Steel,Fairy||Stellar
Name a soft drink|Coke/Coca-Cola,Pepsi,Sprite,Root beer|Ginger ale,7 Up/Seven Up,Dr Pepper,Fanta,Mountain Dew,Cream soda|Orange Crush/Crush,A&W,Canada Dry,Barq's/Barqs,Schweppes,Club soda|Brio,Jones,Moxie,Tab,Irn-Bru,Inca Kola,Big Red,Fresca,Vernors,Cheerwine,Mr Pibb,Sunkist,Ramune,Jarritos,Clearly Canadian|Pop Shoppe
Name something at a playground|Slide,Swings,Monkey bars,Sandbox|Seesaw/Teeter-totter,Merry-go-round,Climbing wall,Jungle gym,Tire swing|Zip line,Spring rider,Tunnel,Fire pole,Balance beam,Spider web,Hopscotch|Tetherball,Splash pad/Sprayground,Rope bridge,Chin-up bar,Crow's nest,Spinner,Gaga pit,Talking tube|Witch's hat/Witches hat
Name a kind of sauce|Ketchup,Mustard,Gravy,Barbecue/BBQ|Mayo/Mayonnaise,Ranch,Hot sauce,Soy sauce,Salsa,Alfredo|Pesto,Teriyaki,Tartar,Hollandaise,Marinara,Sriracha,Honey mustard,Sweet and sour,Worcestershire|Chimichurri,Bechamel,Tzatziki,Hoisin,Romesco,Bearnaise,Aioli,Remoulade,Mole,Harissa,Fish sauce,Oyster sauce,Tahini,Gochujang,Ponzu,Veloute|Espagnole
Name a pet|Dog,Cat,Fish,Hamster|Rabbit/Bunny,Bird,Guinea pig,Turtle,Snake,Lizard|Parrot,Gerbil,Mouse,Ferret,Hermit crab,Rat,Chinchilla,Hedgehog,Budgie|Axolotl,Tarantula,Sugar glider,Bearded dragon,Gecko,Iguana,Cockatiel,Canary,Pot-bellied pig,Sea monkeys,Stick insect,Tortoise|Degu
Name a dog from a book, show or movie|Snoopy,Scooby-Doo/Scooby,Clifford,Pluto|Lassie,Goofy,Bluey,Chase,Marshall,Odie,Brian|Beethoven,Toto,Lady,Tramp,Dug,Bolt,Santa's Little Helper,Krypto,Courage,Spot,Slinky|Gromit,Nana,Pongo,Perdita,Old Yeller,Rubble,Skye,Rocky,Zuma,Everest,Fang,Copper,Bullseye,Astro,Ein|Gnasher
Name a wild cat|Lion,Tiger,Cheetah,Leopard|Jaguar,Cougar/Mountain lion/Puma,Lynx,Panther,Bobcat|Snow leopard,Ocelot,Serval,Caracal,Clouded leopard,Wildcat|Margay,Fishing cat,Sand cat,Pallas's cat/Pallas cat/Manul,Jaguarundi,Kodkod,Rusty-spotted cat,Black-footed cat,Oncilla,Marbled cat|Flat-headed cat
Name something you can recycle|Paper,Cans,Bottles/Plastic bottles,Cardboard|Glass,Newspaper,Milk jug,Boxes,Jars|Batteries,Aluminum foil,Electronics,Egg cartons,Magazines,Clothes,Juice boxes|Motor oil,Tires,Printer cartridges,Paint,Scrap metal,Styrofoam,Light bulbs,Phones,Bottle caps,Tetra Paks|Crayons
Name a hairstyle|Ponytail,Braid,Bun,Mohawk|Pigtails,Bob,Buzz cut,Bangs,Afro,Curls|Mullet,Pixie cut,Dreadlocks,Crew cut,French braid,Cornrows,Undercut,Fade,Perm|Beehive,Pompadour,Top knot,Faux hawk,Fishtail braid,Bowl cut,Shag,Bantu knots,Man bun,Quiff,Chignon,Flat top,Rattail|Liberty spikes
Name a kind of muffin or donut|Blueberry,Chocolate chip,Glazed,Boston cream|Bran,Banana,Jelly/Jelly filled,Sprinkle,Honey dip,Apple fritter/Fritter|Lemon poppyseed,Carrot,Pumpkin,Old fashioned,Cruller,Maple dip,Double chocolate,Morning glory|Beignet,Paczki,Zeppole,Long john,Bear claw,Sour cream glazed,Fasnacht,Malasada,Cronut,Sufganiyah,Churro,Bismarck|Timbit/Timbits
Name a dog command or trick|Sit,Stay,Come,Down/Lie down|Roll over,Shake/Paw,Fetch,Speak,Heel|Play dead,Leave it,Drop it,High five,Beg,Spin,Wait|Bow,Crawl,Back up,Place,Touch,Jump,Find it,Settle,Hold,Wave,Sneeze|Bang
Name a Halloween costume|Witch,Ghost,Vampire,Pirate|Zombie,Princess,Superhero,Skeleton,Mummy,Cat|Werewolf,Frankenstein,Clown,Ninja,Pumpkin,Devil,Dinosaur,Angel,Fairy|Scarecrow,Grim Reaper,Banshee,Gargoyle,Jack-o-lantern,Medusa,Headless horseman,Wizard,Black cat,Bat,Crayon,Hot dog,Avocado,Inflatable T-rex|Inflatable sumo wrestler
Name something with a hinge|Door,Laptop,Box,Gate|Cupboard/Cabinet,Window,Glasses,Toilet seat,Stapler,Book|Clam shell,Piano lid,Jewelry box,Mailbox,Locket,Oven door,Car hood,Nutcracker,Flip phone|Drawbridge,Trap door,Lunchbox,Compact mirror,Waffle iron,Garlic press,Pliers,Clothespin,Knee|Mussel
Name a game you can play with no equipment|Tag,Hide and seek,Simon Says,Charades|I Spy,Red Light Green Light,Rock Paper Scissors,Duck Duck Goose,Freeze tag|Twenty Questions/20 Questions,Telephone,Would You Rather,Mother May I,Marco Polo,What Time Is It Mr Wolf,Hot and cold|Sardines,Two truths and a lie,Thumb war,Mafia/Werewolf,Ghost in the graveyard,Categories,Fortunately Unfortunately,Bloody knuckles,Statues,Kick the can|British bulldog/Bulldog
Name something round with a hole in the middle|Donut,Bagel,Tire,Ring|CD/DVD,Lifesaver,Bundt cake,Washer,Cheerio,Hula hoop|Life ring/Life buoy,Pineapple ring,Button,Record,Onion ring,Bracelet,Wreath,Steering wheel,Doughnut peach|Bead,Grommet,Toilet seat,Polo mint,Calamari,Roll of tape/Tape,Torus,Swim ring,Bangle,O-ring|Chinese coin
Name a country that starts and ends with a vowel|Australia,Austria,India|Argentina,Algeria,Uganda,Ukraine,Albania,Estonia|Angola,Armenia,Eritrea,Ethiopia,Indonesia|Andorra,Antigua and Barbuda/Antigua,Eswatini|Equatorial Guinea`
  .split("\n").map((line) => { const [q, ...tiers] = line.split("|"); return { q, tiers: tiers.map((t) => t ? t.split(",").map((a) => a.split("/")) : []) }; });
const norm = (s) => s.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9 ]/g, "").replace(/^the /, "").replace(/ /g, "").replace(/(es|s)$/, "");
function dist(a, b) {   // edit distance, a swapped pair of letters counts as one
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
  }
  return d[a.length][b.length];
}
const allowed = (n) => (n < 5 ? 0 : n < 8 ? 1 : n < 12 ? 2 : 3);   // how many slips autocorrect forgives
function seeded(seed) { return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
class RareFinds {
  constructor(card) {
    this.card = card;
    const s = store.get("rare", null);
    if (s?.qs && (s.practice || s.day === today())) Object.assign(this, s); else this.round(false);
  }
  round(practice) {
    const r = practice ? Math.random : seeded(dayNo() * 7919), idx = [...RARE.keys()];
    for (let i = idx.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
    Object.assign(this, { day: today(), practice, qs: idx.slice(0, 7), n: 0, got: [], typed: "", showing: false, hsDone: false });
    this.save();
  }
  save() { const { day, practice, qs, n, got, typed, showing, hsDone } = this; store.set("rare", { day, practice, qs, n, got, typed, showing, hsDone }); }
  boards() { return ["rare"]; }
  destroy() { clearInterval(this.tick); }
  acts() { return [{ id: "new", label: "Another round" }]; }
  act() { this.destroy(); this.round(true); this.draw(); }
  total() { return this.got.reduce((t, g) => t + (g ? g.pts : 0), 0); }
  draw() {
    this.destroy();
    if (this.n >= 7) return this.finish();
    const Q = RARE[this.qs[this.n]];
    if (this.showing) return this.reveal(Q);
    this.left = 40;
    const row = (s) => `<div class="kr">${[...s].map((k) => k === "<" ? `<button class="k w" data-k="BACK">⌫</button>` : k === ">" ? `<button class="k w" data-k="ENTER">Enter</button>` : `<button class="k" data-k="${k}">${k}</button>`).join("")}</div>`;
    this.card.stage(`<div class="col rf"><div class="rq">${esc(Q.q)}</div><div class="rbar"><span></span></div>
      <div class="rin">${esc(this.typed) || "<em>type an answer</em>"}</div><div class="rmsg"></div>
      <div class="kb">${row("QWERTYUIOP")}${row("ASDFGHJKL")}${row(">ZXCVBNM<")}<div class="kr"><button class="k w mic" data-k="MIC"><ha-icon icon="mdi:microphone"></ha-icon></button><button class="k sp" data-k=" ">space</button><button class="k w" data-k="PASS">Pass</button></div></div></div>`);
    this.status();
    const bar = this.card.root.querySelector(".rbar span");
    this.tick = setInterval(() => {
      if (this.paused) return;
      this.left -= 0.25; if (bar) bar.style.width = `${Math.max(0, this.left / 40 * 100)}%`;
      if (this.left <= 0) this.answer(null);
    }, 250);
  }
  status() { this.card.msg(`${this.practice ? "Practice" : "Today's dive"} · question ${Math.min(this.n + 1, 7)} of 7 · ${this.total()} points`); }
  key(k) {
    if (this.showing || this.n >= 7) { if (k === "ENTER") this.next(); return; }
    if (k === "BACK") this.typed = this.typed.slice(0, -1);
    else if (k === "PASS") return this.answer(null);
    else if (k === "ENTER") { if (this.typed.trim()) this.check(); return; }
    else if (/^[A-Z0-9 ]$/.test(k) && this.typed.length < 30) this.typed += k;
    else return;
    const el = this.card.root.querySelector(".rin"); if (el) el.innerHTML = esc(this.typed) || "<em>type an answer</em>";
  }
  check() {
    const Q = RARE[this.qs[this.n]], t = norm(this.typed);
    // silent autocorrect: the closest listed answer within a few slips counts (exact spellings win ties)
    let best = null;
    for (let tier = 0; tier < 5; tier++) for (const a of Q.tiers[tier] || []) for (const s of a) {
      const n = norm(s), d = n === t ? 0 : dist(n, t);
      if (d <= allowed(Math.max(n.length, t.length)) && (!best || d < best.d)) best = { d, a: a[0], tier };
    }
    if (best) return this.answer({ a: best.a, tier: best.tier, pts: RARE_PTS[best.tier] });
    // not on the list: ask the AI judge (Spark, ~0.2 s) with the clock paused; it can award up to Deep cut, never Krillion
    const said = this.typed.trim(), m = this.card.root.querySelector(".rmsg"), el = this.card.root.querySelector(".rin"), n = this.n;
    this.typed = ""; if (el) el.innerHTML = "<em>type an answer</em>";
    this.paused = true; if (m) m.textContent = `Checking "${said}"…`;
    this.card.judge(Q, said).then((tier) => {
      this.paused = false;
      if (this.n !== n || this.showing) return;
      if (tier !== null) return this.answer({ a: said.toLowerCase().replace(/\b\w/g, (ch) => ch.toUpperCase()), tier, pts: RARE_PTS[tier], ai: true });
      const m2 = this.card.root.querySelector(".rmsg"); if (m2) m2.textContent = `"${said}" isn't on the list. Keep trying!`;
    });
  }
  answer(g) { this.destroy(); this.got[this.n] = g; this.typed = ""; this.showing = true; this.save(); this.draw(); }
  reveal(Q) {
    const g = this.got[this.n];
    this.card.stage(`<div class="col rf"><div class="rq">${esc(Q.q)}</div>
      <div class="big ${g?.tier === 4 ? "krill" : ""}">${g ? `${g.tier === 4 ? "💎 " : ""}${esc(g.a)}: ${RARE_TIER[g.tier]}, +${g.pts}` : "No answer this time"}</div>
      ${g?.ai ? `<div class="info">Not on our list. The AI judge accepted it as ${RARE_TIER[g.tier].toLowerCase()}.</div>` : ""}
      <div class="rall">${Q.tiers.map((t, i) => t.length ? `<div class="${i === 4 ? "krill" : ""}"><h3>${i === 4 ? "💎 " : ""}${RARE_TIER[i]} · ${RARE_PTS[i]}</h3>${t.map((a) => `<span class="${g && g.a === a[0] ? "me" : ""}">${esc(a[0])}</span>`).join("")}</div>` : "").join("")}</div>
      <button class="pill on" data-next="1">${this.n === 6 ? "See my score" : "Next question"}</button></div>`);
    this.status();
  }
  next() { this.showing = false; this.n++; this.save(); this.draw(); }
  finish() {
    const tot = this.total(), best = store.get("rare-best", 0);
    if (!this.hsDone) { this.hsDone = true; this.save(); if (tot > 0 && this.card.highScore("rare", tot, this.practice ? "Practice" : "Daily dive", () => this.draw())) return; }
    if (!this.practice && !this.saved) { this.saved = true; if (tot > best) store.set("rare-best", tot); }
    this.card.stage(`<div class="col rf"><div class="rq">${tot} points</div>
      <div class="rsum">${this.got.map((g, i) => `<div><b>${esc(RARE[this.qs[i]].q)}</b><span>${g ? `${g.tier === 4 ? "💎 " : ""}${esc(g.a)} · +${g.pts}${g.ai ? " (AI judge)" : ""}` : "—"}</span></div>`).join("")}</div>
      <div class="info">${this.practice ? "Practice round." : `Best daily score: ${Math.max(tot, best)}. A new dive tomorrow.`}</div>
      <button class="pill on" data-again="1">Another round</button></div>`);
    this.card.msg(this.practice ? "Practice round done" : "Today's dive done");
  }
  click(e) {
    if (e.target.closest("[data-next]")) return this.next();
    if (e.target.closest("[data-again]")) return this.act();
    const b = e.target.closest("[data-k]"); if (!b) return;
    if (b.dataset.k === "MIC") return this.card.listen((t) => { if (this.showing || this.n >= 7) return; this.typed = t.toUpperCase().replace(/[^A-Z0-9 ]/g, "").trim(); this.check(); });
    this.key(b.dataset.k);
  }
}

/* ───────── Mastermind ───────── */
// Classic: 4 pegs from 6 colors in 10 tries. Master (Super Mastermind): 5 pegs from 8 colors in 12 tries.
const MM_COLORS = ["#ef4444", "#3b82f6", "#22c55e", "#facc15", "#a855f7", "#f97316", "#06b6d4", "#f8fafc"];
const MM_MODES = { classic: { n: 4, colors: 6, tries: 10 }, master: { n: 5, colors: 8, tries: 12 } };
class Mastermind {
  constructor(card) { this.card = card; const s = store.get("mm", null); if (s?.code) Object.assign(this, { master: false }, s); else { this.master = false; this.fresh(false); } }
  get m() { return MM_MODES[this.master ? "master" : "classic"]; }
  fresh(two) { Object.assign(this, { two, setting: two, code: two ? [] : Array.from({ length: this.m.n }, () => rnd(this.m.colors)), rows: [], cur: [], done: false }); this.save(); }
  save() { const { two, master, setting, code, rows, cur, done } = this; store.set("mm", { two, master, setting, code, rows, cur, done }); }
  acts() { return [{ id: "one", label: "vs Wall", on: !this.two }, { id: "two", label: "2 players", on: this.two }, { id: "master", label: "Master", on: this.master }]; }
  boards() { return this.master ? ["mm-master", "mm-classic"] : ["mm-classic", "mm-master"]; }
  act(id) {
    if (id === "master") { this.master = !this.master; this.fresh(this.two); }   // switches size, keeps who's playing
    else this.fresh(id === "two");
    this.card.acts(); this.draw();
  }
  mode() { return `${this.two ? "2 players" : "vs Wall"}${this.master ? " · Master" : ""}`; }
  score(g) {
    let black = 0; const a = Array(8).fill(0), b = Array(8).fill(0);
    g.forEach((v, i) => { if (v === this.code[i]) black++; else { a[v]++; b[this.code[i]]++; } });
    return { black, white: a.reduce((t, n, i) => t + Math.min(n, b[i]), 0) };
  }
  peg(v, hide) { return `<span class="mp ${v === undefined ? "e" : ""}" style="${v !== undefined && !hide ? `background:${MM_COLORS[v]}` : ""}">${v !== undefined && hide ? "●" : ""}</span>`; }
  pegs(f) { return Array.from({ length: this.m.n }, (_, i) => this.peg(...f(i))).join(""); }
  pad() {
    return `<div class="mpad ${this.master ? "m8" : ""}">${MM_COLORS.slice(0, this.m.colors).map((c, i) => `<button class="mp big" data-c="${i}" style="background:${c}"></button>`).join("")}</div>
      <div class="kr"><button class="k w" data-k="BACK">⌫</button><button class="k w" data-k="ENTER">Enter</button></div>`;
  }
  draw() {
    const { n, tries, colors } = this.m;
    if (this.setting) {
      this.card.stage(`<div class="col"><div class="big">Player 1: pick a secret code of ${n}</div><div class="info">Player 2, look away! Colors can repeat.</div>
        <div class="mrow cur">${this.pegs((i) => [this.cur[i], true])}</div>${this.pad()}</div>`);
      this.card.msg(this.mode()); return;
    }
    let rows = "";
    for (let r = 0; r < tries; r++) {
      const g = this.rows[r], live = r === this.rows.length && !this.done, s = g ? this.score(g) : null;
      const fb = s ? [...Array(s.black).fill("b"), ...Array(s.white).fill("w"), ...Array(n - s.black - s.white).fill("")] : Array(n).fill("");
      rows += `<div class="mrow ${live ? "cur" : ""}"><b>${r + 1}</b>${this.pegs((i) => [g ? g[i] : live ? this.cur[i] : undefined])}<span class="mfb">${fb.map((f) => `<i class="${f}"></i>`).join("")}</span></div>`;
    }
    this.card.stage(`<div class="mboard ${this.master ? "m5" : ""}">${rows}</div><div class="col">
      ${this.done ? `<div class="big">${this.rows.at(-1)?.every((v, i) => v === this.code[i]) ? `🎉 Cracked in ${this.rows.length}!` : "Out of tries"}</div><div class="mrow">${this.code.map((v) => this.peg(v)).join("")}</div><button class="pill on" data-again="1">Play again</button>`
        : `${this.pad()}<div class="info">Pick ${n} colors (from ${colors}), then Enter. <b style="color:#111;background:#fff;padding:0 6px;border-radius:6px">●</b> right color, right spot. <b>○</b> right color, wrong spot.</div>`}</div>`);
    this.card.msg(this.done ? this.mode() : `${this.two ? "Player 2" : "Crack the code"}${this.master ? " · Master" : ""} · try ${this.rows.length + 1} of ${tries}`);
  }
  key(k) {
    if (this.done) return;
    const { n, tries } = this.m;
    if (k === "BACK") this.cur.pop();
    else if (k === "ENTER") {
      if (this.cur.length < n) { this.card.msg(`Pick ${n} colors first`); return; }
      if (this.setting) { Object.assign(this, { code: this.cur, cur: [], setting: false }); }
      else {
        this.rows.push(this.cur); this.cur = [];
        if (this.score(this.rows.at(-1)).black === n || this.rows.length === tries) this.done = true;
      }
    } else return;
    this.save(); this.draw();
    if (this.done && this.score(this.rows.at(-1)).black === n)
      this.card.highScore(this.master ? "mm-master" : "mm-classic", this.rows.length, this.two ? "2 players" : "vs Wall", () => this.draw());
  }
  click(e) {
    if (e.target.closest("[data-again]")) return this.act(this.two ? "two" : "one");
    const c = e.target.closest("[data-c]");
    if (c && !this.done && this.cur.length < this.m.n) { this.cur.push(+c.dataset.c); this.save(); this.draw(); return; }
    const k = e.target.closest("[data-k]"); if (k) this.key(k.dataset.k);
  }
}

/* ───────── Battleship ───────── */
const FLEET = [5, 4, 3, 3, 2], FLEET_NAMES = ["Carrier", "Battleship", "Cruiser", "Submarine", "Destroyer"];
function randomFleet() {
  for (;;) {
    const g = Array(100).fill(-1), ships = []; let ok = true;
    for (const [si, len] of FLEET.entries()) {
      let placed = false;
      for (let t = 0; t < 300 && !placed; t++) {
        const h = rnd(2), r = rnd(h ? 10 : 11 - len), c = rnd(h ? 11 - len : 10);
        const cells = Array.from({ length: len }, (_, k) => (h ? r * 10 + c + k : (r + k) * 10 + c));
        if (cells.every((i) => g[i] < 0)) { cells.forEach((i) => { g[i] = si; }); ships.push(cells); placed = true; }
      }
      if (!placed) { ok = false; break; }
    }
    if (ok) return { g, ships, shots: Array(100).fill(0) };   // shots: 0 not fired, 1 miss, 2 hit
  }
}
class Battleship {
  constructor(card) {
    this.sel = -1; this.card = card; const s = store.get("bs", null); if (s?.boards) Object.assign(this, s); else this.fresh(false);
    if (this.phase === "shot") Object.assign(this, { who: 1 - this.who, phase: "cover" });   // left during a hand-over
    if (!this.two && this.phase === "play" && this.turn === 1 && this.winner < 0) this.wallTurn("");   // left while the wall was aiming
  }
  wallTurn(res) {
    this.timer = setTimeout(() => {
      const r2 = this.fire(0, this.aim());
      if (this.allSunk(0)) this.winner = 1;
      this.turn = 0; this.note = `${res ? `You: ${res} · ` : ""}The wall: ${r2}`; this.save(); this.draw();
    }, 900);
  }
  fresh(two) { Object.assign(this, { two, boards: [randomFleet(), randomFleet()], phase: "setup", who: 0, turn: 0, note: "", winner: -1, sel: -1, bad: null }); this.save(); }
  save() { const { two, boards, phase, who, turn, note, winner } = this; store.set("bs", { two, boards, phase, who, turn, note, winner }); }
  destroy() { clearTimeout(this.timer); }
  acts() { return [{ id: "one", label: "vs Wall", on: !this.two }, { id: "two", label: "2 players", on: this.two }]; }
  boards() { return ["bs"]; }
  act(id) { this.destroy(); this.fresh(id === "two"); this.card.acts(); this.draw(); }
  name(p) { return this.two ? `Player ${p + 1}` : p ? "The wall" : "You"; }
  sunk(p, si) { const b = this.boards[p]; return b.ships[si].every((i) => b.shots[i] === 2); }
  allSunk(p) { return this.boards[p].ships.every((_, si) => this.sunk(p, si)); }
  grid(p, mine, active, size) {   // mine: show the ships (own fleet); active: tap to fire
    const b = this.boards[p];
    let h = "";
    for (let i = 0; i < 100; i++) {
      const s = b.shots[i], ship = b.g[i], sunk = ship >= 0 && s === 2 && this.sunk(p, ship);
      const cls = ["bc", mine && ship >= 0 ? "ship" : "", s === 1 ? "miss" : "", s === 2 ? "hit" : "", sunk ? "sunk" : "", active && !s ? "aim" : ""].join(" ");
      h += active && !s ? `<button class="${cls}" data-i="${i}"></button>` : `<div class="${cls}">${s === 2 ? "✕" : s === 1 ? "•" : ""}</div>`;
    }
    return `<div class="bg" style="grid-template-columns:repeat(10,${size}px);grid-template-rows:repeat(10,${size}px)">${h}</div>`;
  }
  left(p) { return FLEET_NAMES.filter((_, si) => !this.sunk(p, si)); }
  placeGrid(p) {   // setup board: every square is tappable; the picked ship is outlined, a blocked spot shows red
    const b = this.boards[p], sel = this.sel >= 0 ? b.ships[this.sel] : [], bad = new Set(this.bad || []);
    let h = "";
    for (let i = 0; i < 100; i++) h += `<button class="bc ${b.g[i] >= 0 ? "ship" : ""} ${sel.includes(i) ? "sel" : ""} ${bad.has(i) ? "bad" : ""}" data-p="${i}"></button>`;
    return `<div class="bg" style="grid-template-columns:repeat(10,62px);grid-template-rows:repeat(10,62px)">${h}</div>`;
  }
  layout(len, at, horiz, k = 0) {   // cells for a ship of len with its k-th square on `at`, slid back onto the board if it runs off
    const r = Math.floor(at / 10), c = at % 10;
    let r0 = horiz ? r : r - k, c0 = horiz ? c - k : c;
    r0 = Math.max(0, Math.min(r0, horiz ? 9 : 10 - len)); c0 = Math.max(0, Math.min(c0, horiz ? 10 - len : 9));
    return Array.from({ length: len }, (_, j) => (horiz ? r0 * 10 + c0 + j : (r0 + j) * 10 + c0));
  }
  place(i) {
    const b = this.boards[this.who], hit = b.g[i];
    if (this.sel < 0 || (hit >= 0 && hit !== this.sel)) { this.sel = hit >= 0 ? hit : -1; this.bad = null; this.note = ""; return this.draw(); }   // pick a ship
    const cells = b.ships[this.sel], horiz = cells[1] - cells[0] === 1;
    const next = hit === this.sel ? this.layout(cells.length, i, !horiz, cells.indexOf(i))   // tap the picked ship: turn it 90° about that square
      : this.layout(cells.length, i, horiz);                                                   // tap elsewhere: move it there
    const clash = next.filter((j) => b.g[j] >= 0 && b.g[j] !== this.sel);
    if (clash.length) {   // red lock-out: show where it would go, don't move
      clearTimeout(this.timer); this.bad = next; this.note = "Can't go there: it overlaps another ship"; this.draw();
      this.timer = setTimeout(() => { this.bad = null; this.note = ""; this.draw(); }, 1400);
      return;
    }
    cells.forEach((j) => { b.g[j] = -1; }); next.forEach((j) => { b.g[j] = this.sel; }); b.ships[this.sel] = next;
    this.bad = null; this.note = ""; this.save(); this.draw();
  }
  draw() {
    const me = this.who, foe = 1 - me;
    if (this.phase === "cover") {
      this.card.stage(`<div class="col bcover"><div class="big">${esc(this.note)}</div><div class="info">Pass the screen to ${this.name(me)}. No peeking at the other fleet!</div>
        <button class="pill on" data-ready="1">I'm ${this.name(me)}, show my turn</button></div>`);
      this.card.msg("2 players"); return;
    }
    if (this.phase === "setup") {
      const ships = this.boards[me].ships, chips = FLEET_NAMES.map((n, si) => `<button class="pill ${this.sel === si ? "on" : ""}" data-ship="${si}">${n} (${FLEET[si]})</button>`).join("");
      this.card.stage(`<div class="col"><div class="big">${this.two ? `${this.name(me)}: your fleet` : "Your fleet"}</div>${this.placeGrid(me)}</div>
        <div class="col bplace"><div class="info">${this.sel >= 0 ? `<b>${FLEET_NAMES[this.sel]}</b> picked: tap a square to move it there, tap the ship again to turn it.` : "Tap a ship to pick it up, then tap where it should go. Tap it again to turn it."}</div>
        <div class="bchips">${chips}</div>
        <div class="kr"><button class="pill" data-shuffle="1">Shuffle ships</button><button class="pill on" data-start="1">${this.two && me === 0 ? "Done, pass to Player 2" : "Start battle"}</button></div>
        </div>`);
      this.card.msg(this.note || (this.two ? "2 players · placing ships" : "vs Wall · placing ships")); return;
    }
    const over = this.winner >= 0, mine = !this.two || over ? 0 : me, theirs = 1 - mine;
    const myTurn = !over && (this.two || this.turn === 0);
    this.card.stage(`<div class="col"><div class="bh">${this.two ? "Their waters" : "The wall's waters"}</div>${this.grid(theirs, over, myTurn && this.phase === "play", 64)}
        <div class="info">${this.left(theirs).length} ships left: ${this.left(theirs).join(", ")}</div></div>
      <div class="col"><div class="bh">${this.two && !over ? `${this.name(mine)}'s fleet` : "Your fleet"}</div>${this.grid(mine, true, false, 38)}
        <div class="info">${this.left(mine).length} ships left</div>
        ${over ? `<button class="pill on" data-again="1">Play again</button>` : ""}</div>`);
    this.card.msg(over ? (this.two ? `🎉 ${this.name(this.winner)} wins!` : this.winner === 0 ? "🎉 You sank the wall's fleet!" : "The wall sank your fleet") : this.note || (myTurn ? `${this.two ? this.name(me) : "Your"}${this.two ? "'s" : ""} turn: tap a square to fire` : "The wall is aiming…"));
  }
  fire(p, i) {   // p = the board being fired at
    const b = this.boards[p]; if (b.shots[i]) return null;
    b.shots[i] = b.g[i] >= 0 ? 2 : 1;
    const si = b.g[i];
    return si < 0 ? "Miss" : this.sunk(p, si) ? `Sank the ${FLEET_NAMES[si]}!` : "Hit!";
  }
  aim() {   // the wall: hunt on a checkerboard, then work along hits until the ship sinks
    const b = this.boards[0], S = b.shots, open = (r, c) => r >= 0 && r < 10 && c >= 0 && c < 10 && !S[r * 10 + c];
    const live = [...Array(100).keys()].filter((i) => S[i] === 2 && !this.sunk(0, b.g[i]));
    let cand = [];
    for (const i of live) for (const [dr, dc] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
      const r = Math.floor(i / 10), c = i % 10;
      if (!open(r + dr, c + dc)) continue;
      const back = (r - dr) * 10 + (c - dc), line = r - dr >= 0 && r - dr < 10 && c - dc >= 0 && c - dc < 10 && live.includes(back);
      cand.push({ j: (r + dr) * 10 + c + dc, w: line ? 3 : 1 });
    }
    if (cand.length) { const m = Math.max(...cand.map((x) => x.w)); cand = cand.filter((x) => x.w === m).map((x) => x.j); }
    if (!cand.length) cand = [...Array(100).keys()].filter((i) => !S[i] && (Math.floor(i / 10) + (i % 10)) % 2 === 0);
    if (!cand.length) cand = [...Array(100).keys()].filter((i) => !S[i]);
    return cand[rnd(cand.length)];
  }
  click(e) {
    if (e.target.closest("[data-again]")) return this.act(this.two ? "two" : "one");
    if (e.target.closest("[data-shuffle]")) { this.boards[this.who] = randomFleet(); this.sel = -1; this.save(); return this.draw(); }
    const ship = e.target.closest("[data-ship]"); if (ship) { this.sel = this.sel === +ship.dataset.ship ? -1 : +ship.dataset.ship; this.bad = null; return this.draw(); }
    const sq = e.target.closest("[data-p]"); if (sq && this.phase === "setup") return this.place(+sq.dataset.p);
    if (e.target.closest("[data-start]")) {
      clearTimeout(this.timer); Object.assign(this, { sel: -1, bad: null });
      if (this.two && this.who === 0) Object.assign(this, { who: 1, phase: "cover", note: "Player 1's ships are set" });
      else if (this.two) Object.assign(this, { who: 0, phase: "cover", note: "Both fleets are ready. Player 1 fires first" });
      else Object.assign(this, { phase: "play", turn: 0, note: "" });
      this.save(); return this.draw();
    }
    if (e.target.closest("[data-ready]")) {
      const setupP2 = this.two && this.boards[1].shots.every((s) => !s) && this.boards[0].shots.every((s) => !s) && this.note === "Player 1's ships are set";
      Object.assign(this, { phase: setupP2 ? "setup" : "play", note: "" }); this.save(); return this.draw();
    }
    const c = e.target.closest("[data-i]"); if (!c || this.phase !== "play" || this.winner >= 0) return;
    if (!this.two && this.turn !== 0) return;
    const foe = this.two ? 1 - this.who : 1, res = this.fire(foe, +c.dataset.i); if (!res) return;
    if (this.allSunk(foe)) {
      this.winner = this.two ? this.who : 0; this.note = ""; this.save(); this.draw();
      if (!this.two) this.card.highScore("bs", this.boards[1].shots.filter(Boolean).length, "vs Wall", () => this.draw());   // fewest shots to sink the wall's fleet
      return;
    }
    if (this.two) {   // show the result, then cover the screen for the hand-over
      this.note = `${res}`; this.phase = "shot"; this.save(); this.draw();
      this.timer = setTimeout(() => { Object.assign(this, { who: foe, phase: "cover", note: `${this.name(1 - foe)}: ${res}` }); this.save(); this.draw(); }, 1600);
      return;
    }
    this.turn = 1; this.note = `You: ${res}`; this.save(); this.draw();
    this.wallTurn(res);
  }
}

/* ───────── Globle ───────── */
// Guess the mystery country. Each guess is painted on a globe you can spin: the closer its border is to the mystery
// country's border, the deeper the red (pale pink = far away). Daily = one country a day, the same all day; Practice = as
// many as you like. Distances are the shortest gap between the two outlines, so neighbours are 0 km.
let GLOBE = null;
async function loadGlobe() {
  if (GLOBE) return GLOBE;
  if (!window.WALL_GLOBLE) await import("/wall_themes/wall-games-globle.js?v=2").catch((err) => console.warn("wall-games: no globe data", err));
  const W = window.WALL_GLOBLE; if (!W) return null;
  const R = Math.PI / 180;
  const C = W.n.map((name, i) => {
    const rings = W.r[i].map((str) => { const a = str.split(",").map(Number), out = new Float32Array(a.length); for (let k = 0; k < a.length; k++) out[k] = a[k] / 20; return out; });
    let n = 0; for (const r of rings) n += r.length / 2;
    const v = new Float64Array(n * 3); let j = 0, cx = 0, cy = 0, cz = 0;   // unit vectors for distances, and the centre to spin to
    for (const r of rings) for (let k = 0; k < r.length; k += 2) {
      const lo = r[k] * R, la = r[k + 1] * R, c = Math.cos(la);
      v[j++] = c * Math.cos(lo); v[j++] = c * Math.sin(lo); v[j++] = Math.sin(la);
    }
    const big = rings.reduce((b, r) => (r.length > b.length ? r : b), rings[0] || new Float32Array());
    for (let k = 0; k < big.length; k += 2) { const lo = big[k] * R, la = big[k + 1] * R, c = Math.cos(la); cx += c * Math.cos(lo); cy += c * Math.sin(lo); cz += Math.sin(la); }
    return { name, secret: !!W.s[i], flag: W.f?.[i] || "", rings, v, lon: Math.atan2(cy, cx) / R, lat: Math.atan2(cz, Math.hypot(cx, cy)) / R };
  });
  const norm = (t) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/^the /, "").replace(/\bst\.? /g, "saint ").replace(/[^a-z0-9]+/g, " ").trim();
  const keys = [];   // [normalized text, country index]
  C.forEach((c, i) => keys.push([norm(c.name), i]));
  for (const [a, i] of Object.entries(W.a)) keys.push([norm(a), i]);
  GLOBE = { C, keys, norm, pool: C.map((c, i) => (c.secret ? i : -1)).filter((i) => i >= 0) };
  return GLOBE;
}
function globeKm(a, b) {   // shortest great-circle gap between two outlines (vertex to vertex), km
  const A = a.v, B = b.v; let best = -2;
  for (let i = 0; i < A.length; i += 3) {
    const x = A[i], y = A[i + 1], z = A[i + 2];
    for (let j = 0; j < B.length; j += 3) { const d = x * B[j] + y * B[j + 1] + z * B[j + 2]; if (d > best) best = d; }
  }
  const km = Math.acos(Math.min(1, best)) * 6371;
  return km < 25 ? 0 : Math.round(km / 10) * 10;   // the outlines are simplified, so touching borders land within a few km
}
const GL_FAR = 15000;
let FLAG_OK = null;   // does this browser have a colour emoji font? Without one, flags would show as two letters, so leave them out
function flagEmoji(code) {
  if (!code || code === "XK") return "";   // Kosovo has no standard flag emoji
  if (FLAG_OK === null) {
    try {
      const c = document.createElement("canvas"); c.width = c.height = 24; const x = c.getContext("2d", { willReadFrequently: true });
      x.font = "20px sans-serif"; x.textBaseline = "top"; x.fillText("\u{1F1EB}\u{1F1F7}", 0, 0);
      const d = x.getImageData(0, 0, 24, 24).data; FLAG_OK = false;
      for (let i = 0; i < d.length; i += 4) if (d[i + 3] && Math.abs(d[i] - d[i + 2]) > 60) { FLAG_OK = true; break; }   // blue and red pixels = a real flag
    } catch { FLAG_OK = false; }
  }
  return FLAG_OK ? String.fromCodePoint(...[...code].map((ch) => 0x1f1e6 + ch.charCodeAt(0) - 65)) : "";
}
function globleColor(km) {   // pale pink far away -> deep red next door
  const t = 1 - Math.sqrt(Math.min(km, GL_FAR) / GL_FAR);
  return `hsl(0,85%,${Math.round(95 - 69 * t)}%)`;
}
class Globle {
  constructor(card) {
    this.card = card; this.typed = ""; this.rot = { lon: -40, lat: 25 };
    const s = store.get("globle", null);
    Object.assign(this, { practice: false, secret: null, guesses: [], done: false, day: 0 }, s || {});
    this.ready = loadGlobe().then((G) => {
      this.G = G; if (!G) { this.card.msg("Couldn't load the map"); return; }
      if (!this.practice && this.day !== dayNo()) this.fresh(false);
      else if (this.secret == null || !G.C[this.secret]) this.fresh(this.practice);
      this.dist = new Map(this.guesses.map((g) => [g, globeKm(G.C[g], G.C[this.secret])]));
      const last = this.guesses.at(-1); if (last != null) this.rot = { lon: G.C[last].lon, lat: Math.max(-60, Math.min(60, G.C[last].lat)) };
      this.draw();
    });
  }
  fresh(practice) {
    const P = this.G.pool, day = dayNo();
    const daily = () => { const r = seeded(20261226); const order = P.map((i) => [r(), i]).sort((a, b) => a[0] - b[0]).map((x) => x[1]); return order[((day % order.length) + order.length) % order.length]; };
    Object.assign(this, { practice, secret: practice ? P[rnd(P.length)] : daily(), guesses: [], done: false, day, typed: "" });
    this.dist = new Map(); this.save();
  }
  save() { const { practice, secret, guesses, done, day } = this; store.set("globle", { practice, secret, guesses, done, day }); }
  acts() { return [{ id: "daily", label: "Daily", on: !this.practice }, { id: "practice", label: "Practice", on: this.practice }]; }
  boards() { return ["globle"]; }
  act(id) {
    if (!this.G) return;
    if (id === "daily") { if (this.practice || this.day !== dayNo()) { const s = store.get("globle-daily", null); this.fresh(false); if (s?.day === dayNo()) { Object.assign(this, s); this.dist = new Map(this.guesses.map((g) => [g, globeKm(this.G.C[g], this.G.C[this.secret])])); } } }
    else { if (!this.practice) store.set("globle-daily", { practice: false, secret: this.secret, guesses: this.guesses, done: this.done, day: this.day }); this.fresh(true); }
    this.save(); this.card.acts(); this.draw();
  }
  destroy() { cancelAnimationFrame(this._raf); this._gone = true; }
  suggestions() {
    const q = this.G.norm(this.typed); if (!q) return [];
    const seen = new Set(), a = [], b = [];
    for (const [k, i] of this.G.keys) {
      if (seen.has(i) || this.guesses.includes(i)) continue;
      if (k.startsWith(q) || k.split(" ").some((w) => w.startsWith(q))) { a.push(i); seen.add(i); } else if (q.length > 2 && k.includes(q)) { b.push(i); seen.add(i); }
    }
    return [...a, ...b].slice(0, 6);
  }
  find(text) {   // exact name or alias first, then the closest spelling (spoken answers come back as plain words)
    const q = this.G.norm(text); if (!q) return -1;
    const hit = this.G.keys.find(([k]) => k === q); if (hit) return hit[1];
    let best = -1, bd = 99;
    for (const [k, i] of this.G.keys) { const d = dist(k, q); if (d < bd) { bd = d; best = i; } }
    return bd <= Math.max(1, Math.floor(q.length / 4)) ? best : -1;
  }
  guess(i) {
    if (this.done || i < 0) return;
    const C = this.G.C;
    if (this.guesses.includes(i)) { this.card.msg(`Already guessed ${C[i].name}`); return; }
    this.guesses.push(i); this.dist.set(i, globeKm(C[i], C[this.secret])); this.typed = "";
    if (i === this.secret) this.done = true;
    this.save(); this.spinTo(C[i]); this.draw();
    if (this.done) this.card.highScore("globle", this.guesses.length, this.practice ? "Practice" : "Daily", () => this.draw());
  }
  colorOf(i) { return i === this.secret && this.done ? "#22c55e" : globleColor(this.dist.get(i)); }
  draw() {
    if (!this.G) { this.card.stage(`<div class="col"><div class="big">Loading the globe…</div></div>`); return; }
    const st = this.card.root.querySelector(".stage"), size = Math.max(420, Math.min(st.clientHeight - 130, st.clientWidth - 820, 760));
    const C = this.G.C, sorted = [...this.guesses].sort((a, b) => this.dist.get(a) - this.dist.get(b)), last = this.guesses.at(-1);
    const list = sorted.map((i) => `<div class="glrow ${i === last ? "last" : ""}"><i style="background:${this.colorOf(i)}"></i><b>${esc(C[i].name)}${flagEmoji(C[i].flag) ? ` <em class="glflag">${flagEmoji(C[i].flag)}</em>` : ""}</b><span>${i === this.secret ? "Found!" : this.dist.get(i) === 0 ? "touching" : `${this.dist.get(i).toLocaleString()} km`}</span></div>`).join("");
    const row = (k) => `<div class="kr">${[...k].map((c) => c === "<" ? `<button class="k w" data-k="BACK">⌫</button>` : `<button class="k" data-k="${c}">${c}</button>`).join("")}</div>`;
    const side = this.done
      ? `<div class="big">${this.guesses.length === 1 ? "🎯 First try!" : `🎉 ${esc(C[this.secret].name)} in ${this.guesses.length} guesses`}</div>
         <div class="kr"><button class="pill on" data-again="1">${this.practice ? "Another country" : "Practice a few more"}</button></div>`
      : `<div class="glin"><div class="rin">${esc(this.typed) || "<em>type a country</em>"}</div><button class="k mic" data-k="MIC"><ha-icon icon="mdi:microphone"></ha-icon></button></div>
         <div class="glsug"></div>
         <div class="kb s">${row("QWERTYUIOP")}${row("ASDFGHJKL")}${row("ZXCVBNM<")}<div class="kr"><button class="k sp" data-k=" ">space</button><button class="k w" data-k="ENTER">Guess</button></div></div>`;
    this.card.stage(`<div class="gl"><div class="glw"><canvas width="${size}" height="${size}" style="width:${size}px;height:${size}px"></canvas></div>
      <div class="glside">${side}<div class="glkey">far<span class="bar"></span>close</div><div class="gllist">${list || `<div class="info" style="max-width:none">Guess any country. The globe shows how close you are: the redder, the closer. Drag the globe to spin it.</div>`}</div></div></div>`);
    this.sug();
    this.card.msg(this.done ? (this.practice ? "Practice" : "Today's country") : `${this.practice ? "Practice" : "Daily"} · guess ${this.guesses.length + 1}`);
    this.canvas(size);
  }
  sug() {
    const el = this.card.root.querySelector(".glsug"); if (!el) return;
    el.innerHTML = this.suggestions().map((i) => `<button class="pill" data-gi="${i}">${esc(this.G.C[i].name)}</button>`).join("");
    const rin = this.card.root.querySelector(".glin .rin"); if (rin) rin.innerHTML = esc(this.typed) || "<em>type a country</em>";
  }
  canvas(size) {
    const cv = this.card.root.querySelector(".glw canvas"); if (!cv) return;
    const dpr = window.devicePixelRatio || 1; cv.width = size * dpr; cv.height = size * dpr;
    const ctx = cv.getContext("2d"); ctx.scale(dpr, dpr); this.ctx = ctx; this.size = size;
    let drag = null;
    cv.onpointerdown = (e) => { cv.setPointerCapture(e.pointerId); drag = { x: e.clientX, y: e.clientY, lon: this.rot.lon, lat: this.rot.lat }; cancelAnimationFrame(this._raf); cv.style.cursor = "grabbing"; };
    cv.onpointermove = (e) => {
      if (!drag) return; const k = 180 / Math.PI / (size / 2 - 6);
      this.rot = { lon: drag.lon - (e.clientX - drag.x) * k, lat: Math.max(-85, Math.min(85, drag.lat + (e.clientY - drag.y) * k)) };
      if (!this._pend) { this._pend = true; requestAnimationFrame(() => { this._pend = false; this.paint(); }); }
    };
    cv.onpointerup = cv.onpointercancel = () => { drag = null; cv.style.cursor = "grab"; };
    this.paint();
  }
  spinTo(c) {
    const from = { ...this.rot }, to = { lon: c.lon, lat: Math.max(-60, Math.min(60, c.lat)) }, t0 = performance.now();
    let dl = ((to.lon - from.lon + 540) % 360) - 180;
    const step = (t) => {
      if (this._gone) return; const p = Math.min(1, (t - t0) / 700), e = p < .5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2;
      this.rot = { lon: from.lon + dl * e, lat: from.lat + (to.lat - from.lat) * e }; this.paint();
      if (p < 1) this._raf = requestAnimationFrame(step);
    };
    cancelAnimationFrame(this._raf); this._raf = requestAnimationFrame(step);
  }
  paint() {
    const ctx = this.ctx, S = this.size; if (!ctx || !this.G) return;
    const R = S / 2 - 6, cx = S / 2, cy = S / 2, D = Math.PI / 180;
    const l0 = this.rot.lon * D, p0 = this.rot.lat * D, sp0 = Math.sin(p0), cp0 = Math.cos(p0);
    const dark = getComputedStyle(this.card).getPropertyValue("--wt-dark").trim() === "1";
    ctx.clearRect(0, 0, S, S);
    const sea = ctx.createRadialGradient(cx - R * .3, cy - R * .35, R * .1, cx, cy, R);
    sea.addColorStop(0, "#d6e9f8"); sea.addColorStop(1, "#9cc3e4");
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fillStyle = sea; ctx.fill();
    const guessed = new Set(this.guesses);
    const order = this.G.C.map((_, i) => i).sort((a, b) => (guessed.has(a) ? 1 : 0) - (guessed.has(b) ? 1 : 0));   // guessed ones on top
    for (const i of order) {
      const c = this.G.C[i], g = guessed.has(i);
      ctx.beginPath(); let any = false, minx = 1e9, maxx = -1e9, miny = 1e9, maxy = -1e9;
      for (const r of c.rings) {
        let vis = false; const pts = [];
        for (let k = 0; k < r.length; k += 2) {
          const lo = r[k] * D - l0, la = r[k + 1] * D, cl = Math.cos(la), sl = Math.sin(la), cosc = sp0 * sl + cp0 * cl * Math.cos(lo);
          let x = cl * Math.sin(lo), y = cp0 * sl - sp0 * cl * Math.cos(lo);
          if (cosc < 0) { const m = Math.hypot(x, y) || 1; x /= m; y /= m; } else vis = true;   // behind the globe: pin to the rim
          pts.push(cx + x * R, cy - y * R);
        }
        if (!vis) continue; any = true;
        ctx.moveTo(pts[0], pts[1]);
        for (let k = 2; k < pts.length; k += 2) { ctx.lineTo(pts[k], pts[k + 1]); }
        ctx.closePath();
        for (let k = 0; k < pts.length; k += 2) { if (pts[k] < minx) minx = pts[k]; if (pts[k] > maxx) maxx = pts[k]; if (pts[k + 1] < miny) miny = pts[k + 1]; if (pts[k + 1] > maxy) maxy = pts[k + 1]; }
      }
      if (!any) continue;
      ctx.fillStyle = g ? this.colorOf(i) : "#efe9dc"; ctx.fill("evenodd");
      ctx.lineWidth = g ? 1.2 : .6; ctx.strokeStyle = g ? "rgba(90,0,0,.55)" : "rgba(60,60,60,.35)"; ctx.stroke();
      if (g && maxx - minx < 7 && maxy - miny < 7) {   // tiny countries and islands: a dot you can see
        ctx.beginPath(); ctx.arc((minx + maxx) / 2, (miny + maxy) / 2, 6, 0, Math.PI * 2); ctx.fillStyle = this.colorOf(i); ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = "rgba(90,0,0,.7)"; ctx.stroke();
      }
    }
    const shade = ctx.createRadialGradient(cx - R * .35, cy - R * .4, R * .2, cx, cy, R);
    shade.addColorStop(0, "rgba(255,255,255,.12)"); shade.addColorStop(1, dark ? "rgba(0,0,0,.35)" : "rgba(0,0,0,.18)");
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fillStyle = shade; ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = "rgba(0,0,0,.25)"; ctx.stroke();
  }
  key(k) {
    if (!this.G || this.done) return;
    if (k === "MIC") return this.card.listen((text) => { const i = this.find(text); if (i < 0) this.card.msg(`Heard "${text}" — not a country I know`); else this.guess(i); });
    if (k === "BACK") this.typed = this.typed.slice(0, -1);
    else if (k === "ENTER") {
      const i = this.find(this.typed), s = this.suggestions();
      if (i >= 0 && this.G.norm(this.typed).length > 2) return this.guess(i);
      if (s.length === 1) return this.guess(s[0]);
      this.card.msg(s.length ? "Tap one of the suggestions" : "Not a country I know"); return;
    } else if (/^[A-Z ]$/.test(k) && this.typed.length < 30 && !(k === " " && (!this.typed || this.typed.endsWith(" ")))) this.typed += k;
    else return;
    this.sug();
  }
  click(e) {
    if (e.target.closest("[data-again]")) return this.act("practice");
    const g = e.target.closest("[data-gi]"); if (g) return this.guess(+g.dataset.gi);
    const k = e.target.closest("[data-k]"); if (k) this.key(k.dataset.k);
  }
}

/* ───────── Hangman ───────── */
const HANG_MAX = 6;
const HANG_POOL = (() => {   // the crossword clues (a hint on request) and the word-finder themes (the category is shown)
  const out = [], seen = new Set();
  for (const [w, clue] of CLUES) if (w.length >= 4 && !seen.has(w)) { seen.add(w); out.push({ w, clue }); }
  for (const [cat, list] of Object.entries(THEMES)) for (const w of list.split(/\s+/)) if (w.length >= 4 && !seen.has(w)) { seen.add(w); out.push({ w, cat }); }
  return out;
})();
const LETTER_NAMES = { A: "a ay eh", B: "b bee be", C: "c see sea si", D: "d dee", E: "e ee", F: "f ef eff", G: "g gee jee", H: "h aitch", I: "i eye aye", J: "j jay",
  K: "k kay okay", L: "l el ell", M: "m em", N: "n en", O: "o oh owe", P: "p pee pea", Q: "q queue cue", R: "r are ar", S: "s es ess", T: "t tee tea", U: "u you",
  V: "v vee", W: "w double-u doubleyou", X: "x ex", Y: "y why", Z: "z zee zed" };
class Hangman {
  constructor(card) { this.card = card; const s = store.get("hang", null); if (s?.word) Object.assign(this, s); else this.fresh(); }
  fresh(two = false) {
    const e = HANG_POOL[rnd(HANG_POOL.length)];
    Object.assign(this, { word: two ? "" : e.w, clue: two ? "" : e.clue || "", cat: two ? "" : e.cat || "", guessed: [], wrong: 0, done: false, hint: false, two, setting: two, cur: "" });
    this.save();
  }
  save() { const { word, clue, cat, guessed, wrong, done, hint, two, setting } = this; store.set("hang", { word, clue, cat, guessed, wrong, done, hint, two, setting }); }
  acts() { return [{ id: "new", label: "New word", on: !this.two }, { id: "two", label: "2 players", on: !!this.two }, ...(this.clue && !this.done && !this.two ? [{ id: "hint", label: this.hint ? "Hint shown" : "Hint", on: this.hint }] : [])]; }
  act(id) {
    if (id === "hint") { if (!this.hint && this.clue && !this.done) { this.hint = true; this.save(); } }
    else this.fresh(id === "two");
    this.card.acts(); this.draw();
  }
  won() { return [...this.word].every((ch) => this.guessed.includes(ch)); }
  figure() {
    const n = this.wrong, part = (i, svg) => (n > i ? svg : "");
    return `<svg viewBox="0 0 220 260" width="330" height="390" style="stroke:var(--wt-text,#1e293b);stroke-width:7;stroke-linecap:round;fill:none">
      <path d="M20 245H150M50 245V20H140V45" style="opacity:.55"/>
      ${part(0, `<circle cx="140" cy="72" r="26"/>`)}${part(1, `<path d="M140 98V170"/>`)}${part(2, `<path d="M140 118L108 148"/>`)}${part(3, `<path d="M140 118L172 148"/>`)}
      ${part(4, `<path d="M140 170L114 214"/>`)}${part(5, `<path d="M140 170L166 214"/>`)}
      ${n >= HANG_MAX ? `<path d="M129 64l8 8m0-8l-8 8M143 64l8 8m0-8l-8 8" style="stroke-width:4"/>` : this.done ? `<path d="M128 80q12 10 24 0" style="stroke-width:4"/>` : ""}</svg>`;
  }
  draw() {
    this.card.acts();
    const row = (s, cls = (k) => "") => `<div class="kr">${[...s].map((k) => k === "<" ? `<button class="k w" data-k="BACK">⌫</button>` : k === ">" ? `<button class="k w" data-k="ENTER">Enter</button>` : `<button class="k ${cls(k)}" data-k="${k}">${k}</button>`).join("")}</div>`;
    if (this.setting) {
      this.card.stage(`<div class="col"><div class="big">Player 1: type a secret word</div><div class="info">Player 2, look away! 3 to 12 letters; the letters stay hidden.</div>
        <div class="rin">${this.cur ? "●".repeat(this.cur.length) : "<em>secret word</em>"}</div>
        <div class="kb">${row("QWERTYUIOP")}${row("ASDFGHJKL")}${row(">ZXCVBNM<")}</div></div>`);
      this.card.msg("2 players"); return;
    }
    const lost = this.wrong >= HANG_MAX, show = (ch) => this.guessed.includes(ch) || this.done;
    const slots = [...this.word].map((ch) => `<span class="hgl ${this.done && !this.guessed.includes(ch) ? "miss" : ""}">${show(ch) ? ch : ""}</span>`).join("");
    const kcls = (k) => (this.guessed.includes(k) ? (this.word.includes(k) ? "g" : "b") : "");
    this.card.stage(`<div class="hg">${this.figure()}<div class="col">
        ${this.cat ? `<div class="hgcat">Category: <b>${esc(this.cat)}</b></div>` : (this.hint || this.done) && this.clue ? `<div class="hgcat">Hint: <b>${esc(this.clue)}</b></div>` : this.two ? "" : `<div class="hgcat dim">${this.word.length} letters · tap Hint for a clue</div>`}
        <div class="hgw">${slots}</div>
        <div class="hglives">${"❤️".repeat(HANG_MAX - this.wrong)}${"🤍".repeat(this.wrong)}</div>
        ${this.done ? `<button class="pill on" data-again="1">Play again</button>` : ""}
        <div class="kb">${row("QWERTYUIOP", kcls)}${row("ASDFGHJKL", kcls)}${row("ZXCVBNM", kcls)}${this.done ? "" : `<div class="kr"><button class="k mic" data-k="MIC"><ha-icon icon="mdi:microphone"></ha-icon></button><span class="hint">say a letter or the whole word</span></div>`}</div>
      </div></div>`);
    const st = store.get("hang-stats", { played: 0, won: 0, streak: 0 });
    this.card.msg(this.done ? (lost ? `Out of tries! The word was ${this.word}` : `🎉 You got it${this.two ? ", Player 2" : ""}!`) + (this.two ? "" : ` · won ${st.won} of ${st.played}, streak ${st.streak}`)
      : `${HANG_MAX - this.wrong} ${HANG_MAX - this.wrong === 1 ? "try" : "tries"} left`);
  }
  finish() {
    this.done = true;
    if (!this.two) { const st = store.get("hang-stats", { played: 0, won: 0, streak: 0 }), w = this.won(); store.set("hang-stats", { played: st.played + 1, won: st.won + (w ? 1 : 0), streak: w ? st.streak + 1 : 0 }); }
  }
  guess(ch) {
    if (this.done || this.guessed.includes(ch)) return;
    this.guessed.push(ch); if (!this.word.includes(ch)) this.wrong++;
    if (this.won() || this.wrong >= HANG_MAX) this.finish();
    this.save(); this.draw();
  }
  key(k) {
    if (this.setting) {
      if (k === "BACK") this.cur = this.cur.slice(0, -1);
      else if (k === "ENTER") { if (this.cur.length < 3) { this.card.msg("At least three letters, please"); return; } Object.assign(this, { word: this.cur, cur: "", setting: false }); this.save(); this.card.acts(); }
      else if (/^[A-Z]$/.test(k) && this.cur.length < 12) this.cur += k;
      this.draw(); return;
    }
    if (/^[A-Z]$/.test(k)) this.guess(k);
  }
  click(e) {
    if (e.target.closest("[data-again]")) { this.fresh(this.two); this.card.acts(); this.draw(); return; }
    const b = e.target.closest("[data-k]"); if (!b) return;
    if (b.dataset.k === "MIC") return this.card.listen((t) => this.voice(t));
    this.key(b.dataset.k);
  }
  voice(text) {   // "B", "bee", "letter B", or the whole word
    if (this.done || this.setting) return;
    const t = text.toLowerCase().replace(/^(the )?letter /, "").replace(/[^a-z -]/g, "").trim(), flat = t.replace(/[\s-]+/g, "").toUpperCase();
    if (flat.length === this.word.length && flat.length > 1 && !Object.values(LETTER_NAMES).some((v) => v.split(" ").includes(t))) {   // a whole-word guess: wrong costs a try
      if (flat === this.word) { [...flat].forEach((ch) => this.guessed.includes(ch) || this.guessed.push(ch)); this.finish(); }
      else { this.wrong++; if (this.wrong >= HANG_MAX) this.finish(); this.save(); this.draw(); this.card.msg(`Not ${flat}. ${HANG_MAX - this.wrong} left`); return; }
      this.save(); this.draw(); return;
    }
    const L = Object.entries(LETTER_NAMES).find(([, v]) => v.split(" ").includes(t))?.[0] || (flat.length === 1 ? flat : "");
    if (!L) { this.card.msg(`Heard "${text}". Say one letter, or the whole word`); return; }
    if (this.guessed.includes(L)) { this.card.msg(`${L} was already guessed`); return; }
    this.guess(L);
  }
}

/* ───────── Poople (word ladder to POOP, after poople.io) ───────── */
const POOP = "POOP";
const POOPLE_STARTS = `barn bark band bank bean bear beat bell belt bird boat bold bone book boot cake calm camp card cart cash cave chip clap coat code cold
cook cool corn cove crab crow cube dark dart deer desk dish dive dock door dove duck dust farm fast fern fire fish five flag flat foam fold food fork fort frog
game gate gift girl goal goat gold golf hand harp hat hawk heat herb hill home hook horn hose jade jump kick king kite lamb lamp land leaf lime lion load loaf lock
mail mane mask meat milk mint moon moss nest note page park pear pine pink plum pond pool port rain rake ring road rock roof room rope rose ruby sail salt sand
seal seed ship shoe silk sing snow soap sock soup star swim tail tank tent toad town tree tube vase wand wave wind wing wolf wood worm yarn`.split(/\s+/).filter((w) => w.length === 4).map((w) => w.toUpperCase());
let LADDER = null;
async function loadLadder() {   // every word, and its shortest distance to POOP (one letter at a time)
  if (LADDER) return LADDER;
  const D = await loadDict(); if (!D) return null;
  const ok = (w) => D[4].has(w) || (w.endsWith("s") && D[3].has(w.slice(0, 3)));   // plurals of three-letter words (cats, dogs) count
  const words = new Set([...D[4], ...[...D[3]].map((w) => w + "s")].filter(ok).map((w) => w.toUpperCase()));
  POOPLE_STARTS.forEach((w) => words.add(w));
  const next = (w) => { const out = []; for (let i = 0; i < 4; i++) for (let c = 65; c < 91; c++) { const ch = String.fromCharCode(c); if (ch === w[i]) continue; const x = w.slice(0, i) + ch + w.slice(i + 1); if (words.has(x)) out.push(x); } return out; };
  const dist = new Map([[POOP, 0]]), q = [POOP];
  for (let h = 0; h < q.length; h++) for (const x of next(q[h])) if (!dist.has(x)) { dist.set(x, dist.get(q[h]) + 1); q.push(x); }
  const starts = POOPLE_STARTS.filter((w) => (dist.get(w) || 0) >= 3 && dist.get(w) <= 7);
  LADDER = { words, dist, next, starts };
  return LADDER;
}
const oneOff = (a, b) => a.length === b.length && [...a].filter((ch, i) => ch !== b[i]).length === 1;
class Poople {
  constructor(card) {
    this.card = card; this.cur = "";
    Object.assign(this, { practice: false, start: "", path: [], done: false, hints: 0, day: 0 }, store.get("poople", {}) || {});
    loadLadder().then((L) => {
      this.L = L; if (!L) { this.card.msg("Couldn't load the word list"); return; }
      if (!this.practice && this.day !== dayNo()) this.fresh(false); else if (!this.start) this.fresh(this.practice);
      this.draw();
    });
  }
  fresh(practice) {
    const S = this.L.starts, day = dayNo();
    const daily = () => { const r = seeded(20261227); const order = S.map((w) => [r(), w]).sort((a, b) => a[0] - b[0]).map((x) => x[1]); return order[((day % order.length) + order.length) % order.length]; };
    Object.assign(this, { practice, start: practice ? S[rnd(S.length)] : daily(), path: [], done: false, hints: 0, day, cur: "" }); this.save();
  }
  save() { const { practice, start, path, done, hints, day } = this; store.set("poople", { practice, start, path, done, hints, day }); }
  acts() { return [{ id: "daily", label: "Daily", on: !this.practice }, { id: "practice", label: "Practice", on: this.practice }, ...(this.done ? [] : [{ id: "hint", label: "Hint" }, { id: "undo", label: "Undo step" }])]; }
  boards() { return ["poople"]; }
  last() { return this.path.at(-1) || this.start; }
  act(id) {
    if (!this.L) return;
    if (id === "hint") return this.hint();
    if (id === "undo") { if (this.path.length) { this.path.pop(); this.cur = ""; this.save(); this.draw(); } return; }
    if (id === "daily") { if (this.practice || this.day !== dayNo()) { const s = store.get("poople-daily", null); this.fresh(false); if (s?.day === dayNo()) Object.assign(this, s); } }
    else { if (!this.practice) store.set("poople-daily", { practice: false, start: this.start, path: this.path, done: this.done, hints: this.hints, day: this.day }); this.fresh(true); }
    this.save(); this.card.acts(); this.draw();
  }
  hint() {
    if (this.done) return;
    const w = this.last(), d = this.L.dist.get(w);
    if (d == null) { this.card.msg(`There's no way to POOP from ${w}. Undo a step.`); return; }
    const opts = this.L.next(w).filter((x) => this.L.dist.get(x) === d - 1), common = opts.filter((x) => POOPLE_STARTS.includes(x) || x === POOP);
    this.cur = (common[0] || opts[0]); this.hints++; this.save(); this.draw(); this.card.msg(`Try ${this.cur} (tap Enter)`);
  }
  draw() {
    if (!this.L) { this.card.stage(`<div class="info">Loading words…</div>`); return; }
    const par = this.L.dist.get(this.start), rows = [this.start, ...this.path];
    // a letter already in its POOP place is brown; the letter changed at that step has a blue ring
    const tiles = (w, prev, cls = "") => `<div class="wr pl ${cls}">${[...w.padEnd(4)].map((ch, i) => `<div class="wt ${cls === "goal" || !ch.trim() ? "" : ch === POOP[i] ? "pm" : "f"} ${prev && ch.trim() && ch !== prev[i] ? "chg" : ""}">${ch.trim()}</div>`).join("")}</div>`;
    const shown = rows.length > 6 ? rows.slice(-6) : rows;
    const ladder = shown.map((w, i) => { const k = rows.length - shown.length + i; return tiles(w, k ? rows[k - 1] : null, w === POOP ? "won" : ""); }).join("");
    const row = (s) => `<div class="kr">${[...s].map((k) => k === "<" ? `<button class="k w" data-k="BACK">⌫</button>` : k === ">" ? `<button class="k w" data-k="ENTER">Enter</button>` : `<button class="k" data-k="${k}">${k}</button>`).join("")}</div>`;
    this.card.stage(`<div class="pp"><div class="col">
        <div class="ppinfo">Par <b>${par}</b> · steps <b>${this.path.length}</b>${this.hints ? ` · hints ${this.hints}` : ""}</div>
        ${rows.length > 6 ? `<div class="info">… ${rows.length - 6} earlier</div>` : ""}<div class="ppl">${ladder}
        ${this.done ? "" : tiles(this.cur, null, "cur") + `<div class="ppgo">⬇︎</div>` + tiles(POOP, null, "goal")}</div></div>
      <div class="col">${this.done ? `<div class="big">💩 You made it to POOP in ${this.path.length}${this.path.length === par ? " — that's par!" : ` (par ${par})`}</div>
          <div class="info">${[this.start, ...this.path].join(" → ")}</div>${this.practice ? `<button class="pill on" data-again="1">Another word</button>` : `<div class="info">A new word every day. Tap Practice to keep playing.</div>`}`
        : `<div class="info">Change one letter at a time to turn <b>${this.start}</b> into <b>POOP</b>. Every step has to be a real word. Brown letters are already in place; the blue ring marks the letter you changed.</div>
          <div class="kb">${row("QWERTYUIOP")}${row("ASDFGHJKL")}${row(">ZXCVBNM<")}<div class="kr"><button class="k mic" data-k="MIC"><ha-icon icon="mdi:microphone"></ha-icon></button><span class="hint">or say the next word</span></div></div>`}</div></div>`);
    if (!this.done) this.card.msg(this.practice ? "Practice word" : "Today's word");
    else this.card.msg(this.practice ? "Practice" : "Today's Poople is done");
  }
  submit() {
    const w = this.cur, prev = this.last();
    if (w.length < 4) { this.card.msg("Four letters, please"); return; }
    if (!oneOff(w, prev)) { this.card.msg(`Change exactly one letter of ${prev}`); return; }
    if (!this.L.words.has(w)) { this.card.msg(`${w} isn't in the word list`); return; }
    if (poopleRows(this).includes(w)) { this.card.msg(`${w} is already on the ladder`); return; }
    this.path.push(w); this.cur = "";
    if (w === POOP) {
      this.done = true; this.save(); this.card.acts(); this.draw();
      if (!this.hints) { const over = this.path.length - this.L.dist.get(this.start); this.card.highScore("poople", over, `${this.start} in ${this.path.length}`, () => this.draw()); }
      return;
    }
    this.save(); this.draw();
    if (this.L.dist.get(w) == null) this.card.msg(`${w} can't reach POOP. Tap Undo step.`);
  }
  key(k) {
    if (this.done || !this.L) return;
    if (k === "BACK") this.cur = this.cur.slice(0, -1);
    else if (k === "ENTER") return this.submit();
    else if (/^[A-Z]$/.test(k) && this.cur.length < 4) this.cur += k;
    this.draw();
  }
  click(e) {
    if (e.target.closest("[data-again]")) { this.fresh(true); this.card.acts(); this.draw(); return; }
    const b = e.target.closest("[data-k]"); if (!b) return;
    if (b.dataset.k === "MIC") return this.card.listen((t) => this.voice(t));
    this.key(b.dataset.k);
  }
  voice(text) {
    if (this.done) return;
    const letters = text.toUpperCase().replace(/[^A-Z ]/g, "").trim(), spelled = letters.split(/\s+/).every((x) => x.length === 1) ? letters.replace(/\s+/g, "") : "";
    const w = spelled.length === 4 ? spelled : letters.split(/\s+/).find((x) => x.length === 4);
    if (!w) { this.card.msg(`Heard "${text}", which isn't a four-letter word`); return; }
    this.cur = w; this.submit();
  }
}
const poopleRows = (p) => [p.start, ...p.path];

/* ───────── Solitaire (Klondike) ───────── */
const SUITS = ["♠\uFE0E", "♥\uFE0E", "♦\uFE0E", "♣\uFE0E"], RANKS = ["", "A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
const red = (c) => c.s === 1 || c.s === 2;
const SOL = { W: 132, H: 184, G: 26, TOP: 214, MAXH: 640 };   // card size, column gap, tableau top, tableau height
class Solitaire {
  constructor(card) {
    this.card = card; const s = store.get("sol", null);
    if (s?.tab) Object.assign(this, s); else this.deal(store.get("sol-draw", 1));
    this._tick = setInterval(() => { if (!this.won && this.moves && !this.card._ov) this.status(); }, 1000);
  }
  destroy() { clearInterval(this._tick); clearTimeout(this._auto); }
  deal(draw) {
    const deck = shuffle([0, 1, 2, 3].flatMap((s) => Array.from({ length: 13 }, (_, i) => ({ s, r: i + 1, u: false }))));
    const tab = Array.from({ length: 7 }, (_, i) => { const col = deck.splice(0, i + 1); col.at(-1).u = true; return col; });
    Object.assign(this, { nd: draw, tab, stock: deck, waste: [], found: [[], [], [], []], moves: 0, secs: 0, t0: 0, won: false, undo: [], sel: null });
    store.set("sol-draw", draw); this.save();
  }
  save() { const { nd, tab, stock, waste, found, moves, won } = this; store.set("sol", { nd, tab, stock, waste, found, moves, secs: this.elapsed(), won, undo: this.undo.slice(-40) }); }
  elapsed() { return this.secs + (this.t0 && !this.won ? Math.floor((Date.now() - this.t0) / 1000) : 0); }
  acts() { return [{ id: "d1", label: "Draw 1", on: this.nd === 1 }, { id: "d3", label: "Draw 3", on: this.nd === 3 }, { id: "undo", label: "Undo" }, { id: "new", label: "New deal" }]; }
  boards() { return ["sol-1", "sol-3"]; }
  act(id) {
    if (id === "undo") { const u = this.undo.pop(); if (u) { const m = this.moves; Object.assign(this, JSON.parse(u)); this.moves = m + 1; this.save(); this.draw(); } return; }
    if (id === "d1" || id === "d3") { const d = id === "d1" ? 1 : 3; if (d !== this.nd || this.won) this.deal(d); }
    else this.deal(this.nd);
    this.card.acts(); this.draw();
  }
  snap() { const { tab, stock, waste, found } = this; this.undo.push(JSON.stringify({ tab, stock, waste, found })); if (this.undo.length > 40) this.undo.shift(); }
  moved() {
    if (!this.t0) this.t0 = Date.now();
    this.moves++;
    for (const col of this.tab) if (col.length && !col.at(-1).u) col.at(-1).u = true;
    if (this.found.every((f) => f.length === 13)) { this.secs = this.elapsed(); this.won = true; this.t0 = 0; }
    this.save(); this.draw();
    if (this.won) setTimeout(() => this.card.highScore(`sol-${this.nd}`, this.moves, fmtSecs(this.secs), () => this.draw()), 700);
  }
  // where cards can go: f0-f3 (foundations), t0-t6 (tableau)
  canGo(cards, dest) {
    const c = cards[0];
    if (dest[0] === "f") { const f = this.found[+dest[1]]; return cards.length === 1 && c.s === +dest[1] && f.length === c.r - 1; }
    const col = this.tab[+dest[1]], top = col.at(-1);
    return top ? top.u && red(top) !== red(c) && top.r === c.r + 1 : c.r === 13;
  }
  pick(src) {   // src: {p:"w"} | {p:"f",i} | {p:"t",i,k}
    if (src.p === "w") return this.waste.length ? [this.waste.at(-1)] : [];
    if (src.p === "f") return this.found[src.i].length ? [this.found[src.i].at(-1)] : [];
    const col = this.tab[src.i]; return col[src.k]?.u ? col.slice(src.k) : [];
  }
  move(src, dest) {
    const cards = this.pick(src); if (!cards.length || !this.canGo(cards, dest)) return false;
    this.snap();
    if (src.p === "w") this.waste.pop(); else if (src.p === "f") this.found[src.i].pop(); else this.tab[src.i].splice(src.k);
    (dest[0] === "f" ? this.found[+dest[1]] : this.tab[+dest[1]]).push(...cards);
    this.moved(); return true;
  }
  autoDest(src) {   // a tap: foundation first, then a column with cards, then an empty column (kings that aren't already at the bottom)
    const cards = this.pick(src); if (!cards.length) return null;
    if (cards.length === 1 && src.p !== "f" && this.canGo(cards, "f" + cards[0].s)) return "f" + cards[0].s;
    const order = [0, 1, 2, 3, 4, 5, 6].filter((i) => !(src.p === "t" && src.i === i));
    const full = order.find((i) => this.tab[i].length && this.canGo(cards, "t" + i));
    if (full != null) return "t" + full;
    if (cards[0].r === 13 && !(src.p === "t" && src.k === 0)) { const e = order.find((i) => !this.tab[i].length); if (e != null) return "t" + e; }
    return null;
  }
  flip() {
    if (!this.stock.length && !this.waste.length) return;
    this.snap();
    if (this.stock.length) { const n = Math.min(this.nd, this.stock.length); for (let i = 0; i < n; i++) { const c = this.stock.pop(); c.u = true; this.waste.push(c); } }
    else { this.stock = this.waste.reverse().map((c) => ({ ...c, u: false })); this.waste = []; }
    this.moved();
  }
  canFinish() { return !this.won && !this.stock.length && this.waste.length <= 1 && this.tab.every((col) => col.every((c) => c.u)); }
  finishUp() {   // every card is face up: play them to the foundations one by one
    const step = () => {
      if (this.won || this._gone) return;
      const srcs = [{ p: "w" }, ...this.tab.map((col, i) => ({ p: "t", i, k: col.length - 1 }))];
      let best = null;
      for (const s of srcs) { const c = this.pick(s); if (c.length === 1 && this.canGo(c, "f" + c[0].s) && (!best || c[0].r < best.r)) best = { s, r: c[0].r, d: "f" + c[0].s }; }
      if (!best) return;
      this.move(best.s, best.d); this._auto = setTimeout(step, 120);
    };
    step();
  }
  status() { this.card.msg(this.won ? `🎉 Solved in ${this.moves} moves, ${fmtSecs(this.secs)}` : `Moves ${this.moves} · ${fmtSecs(this.elapsed())}`); }
  faces(c) { return `<div class="sc1 ${red(c) ? "r" : ""}"><b>${RANKS[c.r]}<br>${SUITS[c.s]}</b><i>${SUITS[c.s]}</i><b class="br">${RANKS[c.r]}<br>${SUITS[c.s]}</b></div>`; }
  draw() {
    const { W, H, G, TOP, MAXH } = SOL, X = (i) => i * (W + G);
    let html = "";
    const cardEl = (c, x, y, attrs, z) => `<div class="scd ${c.u ? "up" : "dn"}" style="left:${x}px;top:${y}px;z-index:${z}" ${attrs}>${c.u ? this.faces(c) : ""}</div>`;
    const slot = (x, y, attrs, label = "") => `<div class="sslot" style="left:${x}px;top:${y}px" ${attrs}>${label}</div>`;
    html += slot(X(0), 0, `data-pile="stock"`, this.stock.length ? "" : "↻");
    if (this.stock.length) html += `<div class="scd dn" style="left:${X(0)}px;top:0" data-pile="stock"><span class="scnt">${this.stock.length}</span></div>`;
    html += slot(X(1), 0, "");
    const wshow = this.waste.slice(this.nd === 3 ? -3 : -1);
    wshow.forEach((c, i) => { html += cardEl(c, X(1) + i * 34, 0, i === wshow.length - 1 ? `data-src="w"` : "", i + 1); });
    for (let f = 0; f < 4; f++) {
      html += slot(X(3 + f), 0, `data-pile="f${f}"`, `<span class="${f === 1 || f === 2 ? "r" : ""}">${SUITS[f]}</span>`);
      const top = this.found[f].at(-1); if (top) html += cardEl(top, X(3 + f), 0, `data-src="f${f}" data-pile="f${f}"`, 1);
    }
    let tallest = 0;
    this.tab.forEach((col, i) => {
      html += slot(X(i), TOP, `data-pile="t${i}"`);
      const nd = col.filter((c) => !c.u).length, nu = col.length - nd;
      let dd = 18, du = 60; const need = () => nd * dd + Math.max(0, nu - 1) * du + H;
      if (need() > MAXH) du = Math.max(22, (MAXH - H - nd * dd) / Math.max(1, nu - 1));
      if (need() > MAXH) dd = 8;
      let y = TOP;
      col.forEach((c, k) => { html += cardEl(c, X(i), y, c.u ? `data-src="t${i}:${k}" data-pile="t${i}"` : `data-pile="t${i}"`, k + 1); y += c.u ? du : dd; });
      tallest = Math.max(tallest, y - (col.length ? (col.at(-1).u ? du : dd) : 0) + H);
    });
    const fin = this.canFinish();
    this.card.stage(`<div class="sol" style="width:${X(7) - G}px;height:${Math.max(TOP + H, tallest)}px">${html}</div>
      <div class="side solside">${this.won ? `<div class="big">🎉 Solved!</div><div class="info">${this.moves} moves in ${fmtSecs(this.secs)}</div><button class="pill on" data-deal="1">Deal again</button>`
        : `${fin ? `<button class="pill on" data-finish="1">Finish ✨</button>` : ""}<div class="info">Tap a card to send it where it fits, or drag it. Tap the deck to draw ${this.nd === 3 ? "three cards" : "a card"}.</div>`}</div>`);
    this.status(); this.bind();
  }
  bind() {
    const box = this.card.root.querySelector(".sol"); if (!box) return;
    let d = null;
    const parse = (el) => { const v = el.dataset.src; if (!v) return null; if (v === "w") return { p: "w" }; if (v[0] === "f") return { p: "f", i: +v[1] }; const [i, k] = v.slice(1).split(":").map(Number); return { p: "t", i, k }; };
    box.onpointerdown = (e) => {
      const el = e.target.closest(".scd,.sslot"); if (!el || this.won) return;
      if (el.dataset.pile === "stock") { d = { stock: true }; return; }
      const src = parse(el); if (!src) return;
      const els = src.p === "t" ? [...box.querySelectorAll(`[data-src^="t${src.i}:"]`)].filter((x) => +x.dataset.src.split(":")[1] >= src.k) : [el];
      d = { src, els, x: e.clientX, y: e.clientY, moved: false, l0: parseFloat(el.style.left), t0: parseFloat(el.style.top) };
      box.setPointerCapture(e.pointerId);
    };
    box.onpointermove = (e) => {
      if (!d || d.stock) return;
      const dx = e.clientX - d.x, dy = e.clientY - d.y;
      if (!d.moved && Math.hypot(dx, dy) < 12) return;
      d.moved = true; d.els.forEach((x) => { x.style.transform = `translate(${dx}px,${dy}px)`; x.style.zIndex = 500 + +(x.style.zIndex || 0); x.classList.add("drag"); });
    };
    box.onpointerup = (e) => {
      const g = d; d = null; if (!g) return;
      if (g.stock) return this.flip();
      if (!g.moved) { const to = this.autoDest(g.src); if (!to || !this.move(g.src, to)) { g.els[0].classList.add("nope"); setTimeout(() => g.els[0]?.classList.remove("nope"), 300); } return; }
      const cx = g.l0 + (e.clientX - g.x) + SOL.W / 2, cy = g.t0 + (e.clientY - g.y) + SOL.H / 2;
      const col = Math.max(0, Math.min(6, Math.floor((cx + SOL.G / 2) / (SOL.W + SOL.G))));
      const dest = cy < SOL.TOP - 10 ? (col >= 3 ? "f" + (col - 3) : null) : "t" + col;
      if (!dest || !this.move(g.src, dest)) this.draw();
    };
    box.onpointercancel = () => { d = null; this.draw(); };
  }
  click(e) {
    if (e.target.closest("[data-finish]")) return this.finishUp();
    if (e.target.closest("[data-deal]")) { this.deal(this.nd); this.card.acts(); this.draw(); }
  }
}
const fmtSecs = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/* ───────── Pool and Mini golf: top-down canvas games with simple ball physics ───────── */
const PH = {
  seg(b, x1, y1, x2, y2, r, e) {   // ball against a wall segment: push out, bounce off its normal
    const dx = x2 - x1, dy = y2 - y1, L2 = dx * dx + dy * dy; let t = L2 ? ((b.x - x1) * dx + (b.y - y1) * dy) / L2 : 0; t = Math.max(0, Math.min(1, t));
    const px = x1 + t * dx, py = y1 + t * dy; let nx = b.x - px, ny = b.y - py; const d = Math.hypot(nx, ny);
    if (d >= r || d === 0) return false; nx /= d; ny /= d; b.x = px + nx * r; b.y = py + ny * r;
    const vn = b.vx * nx + b.vy * ny; if (vn < 0) { b.vx -= (1 + e) * vn * nx; b.vy -= (1 + e) * vn * ny; }
    return true;
  },
  pair(a, b, d2, e) {   // two equal balls
    const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy); if (d >= d2 || d === 0) return false;
    const nx = dx / d, ny = dy / d, ov = (d2 - d) / 2; a.x -= nx * ov; a.y -= ny * ov; b.x += nx * ov; b.y += ny * ov;
    const rv = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
    if (rv < 0) { const j = -(1 + e) * rv / 2; a.vx -= j * nx; a.vy -= j * ny; b.vx += j * nx; b.vy += j * ny; }
    return true;
  },
  roll(b, decel, dt) { const s = Math.hypot(b.vx, b.vy); if (!s) return; const n = Math.max(0, s - decel * dt); b.vx *= n / s; b.vy *= n / s; if (n < 5) b.vx = b.vy = 0; },
};
const toCanvas = (cv, e) => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) * cv.width / r.width, (e.clientY - r.top) * cv.height / r.height]; };
// Pull-back aiming: press anywhere and drag away from the ball. The shot goes from the finger through the ball, harder
// the further the finger has moved since it touched down. Let go to shoot; slide back to the start to cancel.
const PULL = 330;
const aimFrom = (bx, by, a) => { const dx = bx - a.x, dy = by - a.y, d = Math.hypot(dx, dy); if (d > 6) { a.dx = dx / d; a.dy = dy / d; } a.p = Math.min(1, Math.hypot(a.x - a.sx, a.y - a.sy) / PULL); return a; };
const powerBar = (g, x, y, p) => { g.fillStyle = "rgba(0,0,0,.45)"; g.fillRect(x, y, 220, 18); g.fillStyle = `hsl(${120 - 120 * p},85%,50%)`; g.fillRect(x, y, 220 * p, 18); g.strokeStyle = "#fff"; g.lineWidth = 2; g.strokeRect(x, y, 220, 18); };

/* Pool: 8-ball or 9-ball, vs the wall or 2 players */
const POOL = { W: 1300, H: 650, RAIL: 45, R: 15, DEC: 230, MAXV: 2900, CJ: 38, SJ: 25 };
const POOL_COL = ["#ffffff", "#f5c400", "#1d4ed8", "#dc2626", "#6d28d9", "#f97316", "#15803d", "#7f1d1d", "#111111"];
const POOL_SEGS = (() => {
  const { W, H, CJ, SJ } = POOL, m = W / 2;
  return [[CJ, 0, m - SJ, 0], [m + SJ, 0, W - CJ, 0], [CJ, H, m - SJ, H], [m + SJ, H, W - CJ, H], [0, CJ, 0, H - CJ], [W, CJ, W, H - CJ],
    [CJ, 0, CJ - 12, -26], [0, CJ, -26, CJ - 12], [W - CJ, 0, W - CJ + 12, -26], [W, CJ, W + 26, CJ - 12],
    [CJ, H, CJ - 12, H + 26], [0, H - CJ, -26, H - CJ + 12], [W - CJ, H, W - CJ + 12, H + 26], [W, H - CJ, W + 26, H - CJ + 12],
    [m - SJ, 0, m - SJ + 5, -24], [m + SJ, 0, m + SJ - 5, -24], [m - SJ, H, m - SJ + 5, H + 24], [m + SJ, H, m + SJ - 5, H + 24]];
})();
const POCKETS = (() => { const { W, H } = POOL; return [[-6, -6], [W / 2, -12], [W + 6, -6], [-6, H + 6], [W / 2, H + 12], [W + 6, H + 6]]; })();
const poolGroup = (id) => (id >= 1 && id <= 7 ? "solid" : id >= 9 ? "stripe" : id === 8 ? "eight" : "cue");
class Pool {
  constructor(card) {
    this.card = card; const s = store.get("pool", null);
    if (s?.balls) Object.assign(this, s); else { Object.assign(this, { kind: "8", cpu: true, score: [0, 0], starter: 0 }); this.rack(); }
    this.aim = null; this.moving = false;
  }
  save() { const { kind, cpu, score, starter, balls, turn, groups, inHand, over, broke, note } = this; store.set("pool", { kind, cpu, score, starter, balls, turn, groups, inHand, over, broke, note }); }
  destroy() { cancelAnimationFrame(this._raf); clearTimeout(this._cpuT); this._gone = true; }
  rack() {
    const { W, H, R } = POOL, fx = W * 0.72, fy = H / 2, dx = R * Math.sqrt(3) + 0.8, sp = 2 * R + 0.8, pos = [];
    const rows = this.kind === "8" ? [1, 2, 3, 4, 5] : [1, 2, 3, 2, 1];
    rows.forEach((n, i) => { for (let j = 0; j < n; j++) pos.push([fx + i * dx, fy + (j - (n - 1) / 2) * sp]); });
    let ids;
    if (this.kind === "8") {   // 1 at the apex, 8 in the middle, a solid and a stripe in the back corners
      const so = shuffle([2, 3, 4, 5, 6, 7]), st = shuffle([9, 10, 11, 12, 13, 14, 15]), back = Math.random() < 0.5 ? [so.pop(), st.pop()] : [st.pop(), so.pop()];
      const rest = shuffle([...so, ...st]); ids = []; for (let k = 0; k < 15; k++) ids.push(k === 0 ? 1 : k === 4 ? 8 : k === 10 ? back[0] : k === 14 ? back[1] : rest.pop());
    } else { const rest = shuffle([2, 3, 4, 5, 6, 7, 8]); ids = pos.map((_, k) => (k === 0 ? 1 : k === 4 ? 9 : rest.pop())); }
    this.balls = [{ id: 0, x: W * 0.22, y: H / 2, vx: 0, vy: 0, in: false }, ...ids.map((id, k) => ({ id, x: pos[k][0] + (Math.random() - 0.5) * 0.6, y: pos[k][1] + (Math.random() - 0.5) * 0.6, vx: 0, vy: 0, in: false }))];
    Object.assign(this, { turn: this.starter, groups: [null, null], inHand: "kitchen", over: null, broke: false, note: "Break! Drag the cue ball behind the line to move it, then pull back to shoot." });
    this.save();
  }
  acts() { return [{ id: "k8", label: "8-ball", on: this.kind === "8" }, { id: "k9", label: "9-ball", on: this.kind === "9" }, { id: "cpu", label: "vs Wall", on: this.cpu }, { id: "two", label: "2 players", on: !this.cpu }, { id: "new", label: "New game" }]; }
  act(id) {
    if (this.moving) return;
    if (id === "k8" || id === "k9") { this.kind = id[1]; this.score = [0, 0]; } else if (id === "cpu" || id === "two") { this.cpu = id === "cpu"; this.score = [0, 0]; }
    clearTimeout(this._cpuT); this.starter = 0; this.rack(); this.card.acts(); this.draw();
  }
  name(p) { return this.cpu ? (p ? "The wall" : "You") : `Player ${p + 1}`; }
  cue() { return this.balls[0]; }
  live() { return this.balls.filter((b) => !b.in && b.id); }
  targets(p) {   // balls the player may aim at first
    const L = this.live();
    if (this.kind === "9") { const lo = Math.min(...L.map((b) => b.id)); return L.filter((b) => b.id === lo); }
    const g = this.groups[p]; if (!g) return L.filter((b) => b.id !== 8);
    const mine = L.filter((b) => poolGroup(b.id) === g); return mine.length ? mine : L.filter((b) => b.id === 8);
  }
  myTurn() { return !this.over && !this.moving && !(this.cpu && this.turn === 1); }
  free(x, y, skip) { const { W, H, R } = POOL; return x > R && x < W - R && y > R && y < H - R && this.balls.every((b) => b === skip || b.in || Math.hypot(b.x - x, b.y - y) > 2 * R + 1); }
  // ── drawing ──
  draw() {
    const { W, H, RAIL } = POOL;
    this.card.stage(`<div class="cvw"><canvas width="${W + 2 * RAIL}" height="${H + 2 * RAIL}"></canvas></div><div class="side gside">${this.sideHtml()}</div>`);
    this.cv = this.card.root.querySelector("canvas"); this.g = this.cv.getContext("2d"); this.bg = null; this.bind(); this.paint(); this.status();
    if (this.cpu && this.turn === 1 && !this.over && !this.moving) this.cpuSoon();
  }
  sideHtml() {
    const dots = (p) => {
      const L = this.live(); let ids;
      if (this.kind === "9") ids = p === this.turn ? L.map((b) => b.id).sort((a, b) => a - b) : [];
      else ids = this.groups[p] ? L.filter((b) => poolGroup(b.id) === this.groups[p]).map((b) => b.id).sort((a, b) => a - b) : [];
      return ids.map((id) => `<i class="pdot ${id > 8 ? "st" : ""}" style="--c:${POOL_COL[id > 8 ? id - 8 : id]}">${id}</i>`).join("");
    };
    const row = (p) => `<div class="prow ${this.turn === p && !this.over ? "on" : ""}"><b>${esc(this.name(p))}</b><small>${this.kind === "8" ? (this.groups[p] ? (this.groups[p] === "solid" ? "Solids" : "Stripes") : "Open table") : "Lowest ball first"} · ${this.score[p]} won</small><div class="pdots">${dots(p)}</div></div>`;
    return `${row(0)}${row(1)}<div class="info pnote">${esc(this.note || "")}</div>${this.over ? `<button class="pill on" data-pool="again">Play again</button>` : ""}
      <div class="info">Pull back from the cue ball and let go to shoot; the further you pull, the harder.</div>`;
  }
  side() { const el = this.card.root.querySelector(".gside"); if (el) el.innerHTML = this.sideHtml(); }
  status() {
    if (this.over) { this.card.msg(this.over.w === 0 && this.cpu ? "🎉 You win!" : this.cpu ? "The wall wins" : `🎉 ${this.name(this.over.w)} wins!`); return; }
    const g = this.groups[this.turn], who = this.name(this.turn);
    this.card.msg(this.cpu && this.turn === 1 ? "The wall is lining up a shot…" : `${who}${this.cpu ? "r" : "'s"} turn${this.kind === "8" && g ? ` · ${g === "solid" ? "solids" : "stripes"}` : ""}${this.inHand ? " · ball in hand" : ""}`);
  }
  background() {
    const { W, H, RAIL, CJ } = POOL, c = document.createElement("canvas"); c.width = W + 2 * RAIL; c.height = H + 2 * RAIL; const g = c.getContext("2d");
    g.fillStyle = "#5b3418"; g.beginPath(); g.roundRect(0, 0, c.width, c.height, 26); g.fill();
    g.fillStyle = "#0d5f34"; g.fillRect(RAIL - 14, RAIL - 14, W + 28, H + 28);
    const fl = g.createRadialGradient(c.width / 2, c.height / 2, 80, c.width / 2, c.height / 2, W * 0.7); fl.addColorStop(0, "#1c9a57"); fl.addColorStop(1, "#11743f");
    g.fillStyle = fl; g.fillRect(RAIL, RAIL, W, H);
    g.fillStyle = "#050505"; for (const [x, y] of POCKETS) { g.beginPath(); g.arc(RAIL + x, RAIL + y, x === W / 2 ? 24 : 29, 0, 7); g.fill(); }
    g.strokeStyle = "rgba(255,255,255,.18)"; g.lineWidth = 2; g.beginPath(); g.moveTo(RAIL + W * 0.25, RAIL); g.lineTo(RAIL + W * 0.25, RAIL + H); g.stroke();
    g.fillStyle = "rgba(255,255,255,.35)"; g.beginPath(); g.arc(RAIL + W * 0.72, RAIL + H / 2, 3, 0, 7); g.fill();
    g.fillStyle = "#e9d8a6"; for (let i = 1; i < 8; i++) if (i !== 4) for (const y of [RAIL / 2, H + RAIL * 1.5]) { g.beginPath(); g.arc(RAIL + (W * i) / 8, y, 3.5, 0, 7); g.fill(); }
    for (let i = 1; i < 4; i++) for (const x of [RAIL / 2, W + RAIL * 1.5]) { g.beginPath(); g.arc(x, RAIL + (H * i) / 4, 3.5, 0, 7); g.fill(); }
    void CJ; return c;
  }
  ball(g, b) {
    const { R, RAIL } = POOL, x = RAIL + b.x, y = RAIL + b.y;
    g.fillStyle = "rgba(0,0,0,.3)"; g.beginPath(); g.arc(x + 3, y + 4, R, 0, 7); g.fill();
    const col = POOL_COL[b.id > 8 ? b.id - 8 : b.id];
    g.save(); g.beginPath(); g.arc(x, y, R, 0, 7); g.clip();
    g.fillStyle = b.id > 8 ? "#f8f8f2" : col; g.fillRect(x - R, y - R, 2 * R, 2 * R);
    if (b.id > 8) { g.fillStyle = col; g.fillRect(x - R, y - R * 0.55, 2 * R, R * 1.1); }
    if (b.id) { g.fillStyle = "#fff"; g.beginPath(); g.arc(x, y, R * 0.48, 0, 7); g.fill(); g.fillStyle = "#111"; g.font = `800 ${b.id > 9 ? 10 : 12}px system-ui`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(b.id, x, y + 0.5); }
    const sh = g.createRadialGradient(x - R * 0.4, y - R * 0.45, 1, x, y, R * 1.1); sh.addColorStop(0, "rgba(255,255,255,.55)"); sh.addColorStop(0.35, "rgba(255,255,255,0)"); sh.addColorStop(1, "rgba(0,0,0,.28)");
    g.fillStyle = sh; g.fillRect(x - R, y - R, 2 * R, 2 * R); g.restore();
  }
  ray(ox, oy, dx, dy) {   // first ball the cue ball would touch along (dx,dy): distance and that ball
    const { R, W, H } = POOL; let best = null;
    for (const b of this.live()) {
      const fx = b.x - ox, fy = b.y - oy, t = fx * dx + fy * dy; if (t <= 0) continue;
      const d2 = fx * fx + fy * fy - t * t, rr = 4 * R * R; if (d2 > rr) continue;
      const s = t - Math.sqrt(rr - d2); if (!best || s < best.s) best = { s, b };
    }
    if (best) return best;
    const ts = [dx > 0 ? (W - R - ox) / dx : dx < 0 ? (R - ox) / dx : 1e9, dy > 0 ? (H - R - oy) / dy : dy < 0 ? (R - oy) / dy : 1e9];
    return { s: Math.max(0, Math.min(...ts)), b: null };
  }
  paint() {
    const g = this.g; if (!g) return; const { R, RAIL } = POOL;
    if (!this.bg) this.bg = this.background(); g.drawImage(this.bg, 0, 0);
    for (const b of this.balls) if (!b.in) this.ball(g, b);
    const c = this.cue(), a = this.aim;
    if (this.inHand && this.myTurn() && !c.in) { g.strokeStyle = "rgba(255,255,255,.7)"; g.setLineDash([6, 6]); g.lineWidth = 2; g.beginPath(); g.arc(RAIL + c.x, RAIL + c.y, R + 9, 0, 7); g.stroke(); g.setLineDash([]); }
    if (a && a.mode === "aim" && a.dx != null) {
      const hit = this.ray(c.x, c.y, a.dx, a.dy), gx = c.x + a.dx * hit.s, gy = c.y + a.dy * hit.s;
      g.strokeStyle = "rgba(255,255,255,.8)"; g.lineWidth = 2; g.setLineDash([10, 8]); g.beginPath(); g.moveTo(RAIL + c.x, RAIL + c.y); g.lineTo(RAIL + gx, RAIL + gy); g.stroke(); g.setLineDash([]);
      g.beginPath(); g.arc(RAIL + gx, RAIL + gy, R, 0, 7); g.stroke();
      if (hit.b) { const nx = hit.b.x - gx, ny = hit.b.y - gy, d = Math.hypot(nx, ny) || 1; g.strokeStyle = "rgba(255,230,120,.9)"; g.beginPath(); g.moveTo(RAIL + hit.b.x, RAIL + hit.b.y); g.lineTo(RAIL + hit.b.x + (nx / d) * 130, RAIL + hit.b.y + (ny / d) * 130); g.stroke(); }
      const back = 26 + a.p * 90;   // the cue stick, drawn back by the power
      g.strokeStyle = "#d9b77c"; g.lineWidth = 9; g.lineCap = "round"; g.beginPath(); g.moveTo(RAIL + c.x - a.dx * back, RAIL + c.y - a.dy * back); g.lineTo(RAIL + c.x - a.dx * (back + 380), RAIL + c.y - a.dy * (back + 380)); g.stroke(); g.lineCap = "butt";
      powerBar(g, RAIL + 20, 12, a.p);
    }
  }
  bind() {
    const cv = this.cv;
    cv.onpointerdown = (e) => {
      if (!this.myTurn()) return; const [px, py] = toCanvas(cv, e), x = px - POOL.RAIL, y = py - POOL.RAIL, c = this.cue();
      cv.setPointerCapture(e.pointerId);
      if (this.inHand && Math.hypot(x - c.x, y - c.y) < POOL.R * 2.6) { this.aim = { mode: "place" }; return; }
      this.aim = aimFrom(c.x, c.y, { mode: "aim", sx: x, sy: y, x, y });
    };
    cv.onpointermove = (e) => {
      const a = this.aim; if (!a) return; const [px, py] = toCanvas(cv, e), x = px - POOL.RAIL, y = py - POOL.RAIL, c = this.cue();
      if (a.mode === "place") { const nx = this.inHand === "kitchen" ? Math.min(x, POOL.W * 0.25) : x; if (this.free(nx, y, c)) { c.x = nx; c.y = y; } }
      else { a.x = x; a.y = y; aimFrom(c.x, c.y, a); }
      this.paint();
    };
    cv.onpointerup = () => {
      const a = this.aim; this.aim = null; if (!a) return;
      if (a.mode === "aim" && a.p > 0.04 && a.dx != null) this.shoot(a.dx, a.dy, a.p); else { this.save(); this.paint(); }
    };
    cv.onpointercancel = () => { this.aim = null; this.paint(); };
  }
  // ── the shot ──
  shoot(dx, dy, p) {
    const c = this.cue(), v = Math.max(0.06, p) ** 1.15 * POOL.MAXV;
    c.vx = dx * v; c.vy = dy * v; this.inHand = false; this.moving = true; this.aim = null;
    const L = this.live(); this.shot = { first: null, potted: [], low: L.length ? Math.min(...L.map((b) => b.id)) : 0 };
    this.card.msg("…"); this._last = performance.now(); this._raf = requestAnimationFrame((t) => this.step(t));
  }
  step(t) {
    if (this._gone) return;
    const { R, DEC, W, H } = POOL, dt = Math.min(1 / 30, (t - this._last) / 1000); this._last = t;
    const B = this.balls.filter((b) => !b.in), vmax = Math.max(...B.map((b) => Math.hypot(b.vx, b.vy)));
    const n = Math.max(1, Math.ceil((vmax * dt) / (R * 0.4))), h = dt / n;
    for (let k = 0; k < n; k++) {
      for (const b of B) { if (b.in) continue; b.x += b.vx * h; b.y += b.vy * h; }
      for (const b of B) {
        if (b.in) continue;
        for (const s of POOL_SEGS) PH.seg(b, s[0], s[1], s[2], s[3], R, 0.78);
        if (b.x < -R * 1.6 || b.x > W + R * 1.6 || b.y < -R * 1.6 || b.y > H + R * 1.6 || POCKETS.some(([px, py]) => Math.hypot(b.x - px, b.y - py) < 14)) { b.in = true; b.vx = b.vy = 0; this.shot.potted.push(b.id); }
      }
      for (let i = 0; i < B.length; i++) for (let j = i + 1; j < B.length; j++) {
        const a = B[i], b = B[j]; if (a.in || b.in) continue;
        if (PH.pair(a, b, 2 * R, 0.95) && this.shot.first == null && (a.id === 0 || b.id === 0)) this.shot.first = a.id === 0 ? b.id : a.id;
      }
      for (const b of B) PH.roll(b, DEC, h);
    }
    this.paint();
    if (this.balls.some((b) => !b.in && (b.vx || b.vy))) this._raf = requestAnimationFrame((x) => this.step(x)); else { this.moving = false; this.endShot(); }
  }
  spot(b) {   // back on the foot spot, or the nearest free place behind it
    const { W, H, R } = POOL; let x = W * 0.72; while (!this.free(x, H / 2, b) && x < W - R) x += 2;
    Object.assign(b, { x, y: H / 2, vx: 0, vy: 0, in: false });
  }
  endShot() {
    const s = this.shot, me = this.turn, op = 1 - me, cueIn = s.potted.includes(0), pot = s.potted.filter((id) => id !== 0), c = this.cue();
    let foul = "", end = null, keep = false;
    if (cueIn) foul = "Scratch"; else if (s.first == null) foul = "No ball hit";
    if (this.kind === "9") {
      if (!foul && s.first !== s.low) foul = `Hit the ${s.first} before the ${s.low}`;
      if (pot.includes(9)) { if (!foul) end = me; else this.spot(this.balls.find((b) => b.id === 9)); }
      keep = !foul && pot.length > 0;
    } else {
      const mine = this.groups[me], left = (g) => this.live().filter((b) => poolGroup(b.id) === g).length;
      if (!foul && this.broke) {
        if (mine) { const cleared = left(mine) + pot.filter((id) => poolGroup(id) === mine).length === 0; if (cleared ? s.first !== 8 : poolGroup(s.first) !== mine) foul = "Wrong ball first"; }
        else if (s.first === 8) foul = "Hit the 8 first";
      }
      if (pot.includes(8)) {
        if (!this.broke) this.spot(this.balls.find((b) => b.id === 8));
        else { const clearedBefore = mine && left(mine) === 0 && !pot.some((id) => poolGroup(id) === mine); end = clearedBefore && !foul ? me : op; }
      }
      if (!end && end !== 0 && !foul && this.broke && !mine) { const f = pot.find((id) => id !== 8); if (f) { const g = poolGroup(f); this.groups[me] = g; this.groups[op] = g === "solid" ? "stripe" : "solid"; } }
      const g = this.groups[me]; keep = !foul && (g ? pot.some((id) => poolGroup(id) === g) : pot.some((id) => id !== 8));
    }
    this.broke = true;
    if (cueIn) { c.in = false; const { W, H } = POOL; c.x = W * 0.22; c.y = H / 2; if (!this.free(c.x, c.y, c)) for (let y = 30; y < H; y += 20) if (this.free(c.x, y, c)) { c.y = y; break; } }
    if (end != null) {
      this.over = { w: end }; this.score[end]++; this.starter = 1 - this.starter;
      this.note = end === me ? `${this.name(me)} sank the ${this.kind === "8" ? "8" : "9"}!` : `${this.name(me)} ${pot.includes(8) && !foul ? "sank the 8 too early" : "fouled on the 8"}.`;
    } else if (foul) { this.turn = op; this.inHand = "any"; this.note = `${foul}: ${this.name(op)} ${this.cpu && op === 0 ? "have" : "has"} ball in hand (drag the cue ball anywhere).`; }
    else if (keep) this.note = `${this.name(me)} potted ${pot.join(", ")}: ${this.cpu && me === 0 ? "go again" : "shoots again"}.`;
    else { this.turn = op; this.note = pot.length ? `Potted ${pot.join(", ")}, but not ${this.cpu && me === 0 ? "yours" : "theirs"}.` : "Nothing went in."; }
    this.save(); this.side(); this.paint(); this.status();
    if (this.cpu && this.turn === 1 && !this.over) this.cpuSoon();
  }
  // ── the wall's shot: the straightest clear pot it can find, a little off now and then ──
  cpuSoon() { clearTimeout(this._cpuT); this._cpuT = setTimeout(() => this.cpuShot(), 1100); }
  clear(ax, ay, bx, by, skip) {
    const { R } = POOL, dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1;
    return this.live().concat(this.cue().in ? [] : [this.cue()]).every((b) => {
      if (skip.includes(b)) return true; let t = ((b.x - ax) * dx + (b.y - ay) * dy) / L2; t = Math.max(0, Math.min(1, t));
      return Math.hypot(b.x - (ax + t * dx), b.y - (ay + t * dy)) > 2 * R - 1;
    });
  }
  plan(cx, cy) {
    const { R, DEC, MAXV, W } = POOL, c = this.cue(); let best = null;
    for (const b of this.targets(1)) for (const [px0, py0] of POCKETS) {
      const px = px0 === W / 2 ? px0 : px0 + (px0 < 0 ? 14 : -14), py = py0 + (py0 < 0 ? 12 : -12);
      const ox = px - b.x, oy = py - b.y, d2 = Math.hypot(ox, oy), ux = ox / d2, uy = oy / d2;
      if (px0 === W / 2 && Math.abs(uy) < 0.5) continue;   // side pockets only take a ball coming at them
      const gx = b.x - ux * 2 * R, gy = b.y - uy * 2 * R, vx = gx - cx, vy = gy - cy, d1 = Math.hypot(vx, vy); if (d1 < 1) continue;
      const cos = (vx * ux + vy * uy) / d1; if (cos < 0.3) continue;
      if (!this.clear(cx, cy, gx, gy, [c, b]) || !this.clear(b.x, b.y, px, py, [b, c])) continue;
      const score = (cos * cos * 1000) / (d1 + d2 + 250);
      if (!best || score > best.score) { const v = Math.min(MAXV, 1.18 * Math.sqrt(2 * DEC * d1 + (2 * DEC * (d2 + 140)) / (cos * cos))); best = { score, dx: vx / d1, dy: vy / d1, p: (v / MAXV) ** (1 / 1.15), gx, gy, ux, uy }; }
    }
    return best;
  }
  cpuShot() {
    if (this._gone || this.over || this.turn !== 1 || this.moving) return;
    const { W, H, R } = POOL, c = this.cue();
    if (this.inHand) {   // put the cue ball where the best pot is straight on
      let best = null;
      for (const b of this.targets(1)) for (const [px, py] of POCKETS) {
        const ox = px - b.x, oy = py - b.y, d = Math.hypot(ox, oy);
        for (const back of [160, 240, 320]) {
          let x = b.x - (ox / d) * (2 * R + back), y = b.y - (oy / d) * (2 * R + back); if (this.inHand === "kitchen") x = Math.min(x, W * 0.25);
          if (!this.free(x, y, c)) continue; const p = this.plan(x, y); if (p && (!best || p.score > best.p.score)) best = { x, y, p };
        }
      }
      if (best) { c.x = best.x; c.y = best.y; } else if (this.inHand === "kitchen") { c.x = W * 0.22; c.y = H / 2; }
    }
    let p = this.plan(c.x, c.y);
    if (!p) {   // nothing to pot: roll into the first legal ball
      const t = this.targets(1)[0]; if (!t) return; const dx = t.x - c.x, dy = t.y - c.y, d = Math.hypot(dx, dy);
      p = { dx: dx / d, dy: dy / d, p: 0.42 };
    }
    const err = (Math.random() - 0.5) * 2 * (Math.random() < 0.25 ? 2.2 : 0.7) * Math.PI / 180, ca = Math.cos(err), sa = Math.sin(err);
    this.aim = { mode: "aim", dx: p.dx * ca - p.dy * sa, dy: p.dx * sa + p.dy * ca, p: p.p }; this.paint();
    this._cpuT = setTimeout(() => { const a = this.aim; if (!a || this._gone) return; this.shoot(a.dx, a.dy, a.p); }, 700);
  }
  click(e) { if (e.target.closest("[data-pool=again]")) { this.rack(); this.draw(); } }
}

/* Mini golf: 9 holes, 1 or 2 players taking turns, a scorecard */
const GOLF = { R: 10, CUP: 16, DEC: 170, SAND: 760, MAXV: 1550, MAXS: 8, OX: 20, OY: 20 };
const RR = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const HOLES = [
  { par: 2, name: "Straight shot", out: RR(200, 260, 1200, 440), tee: [300, 350], cup: [1100, 350] },
  { par: 2, name: "Dogleg", out: [[150, 100], [500, 100], [500, 420], [1250, 420], [1250, 620], [150, 620]], tee: [325, 200], cup: [1150, 520] },
  { par: 3, name: "Zig-zag", out: RR(150, 150, 1250, 550), walls: [RR(620, 150, 680, 430), RR(920, 270, 980, 550)], tee: [250, 350], cup: [1150, 350] },
  { par: 2, name: "Bumpers", out: RR(150, 120, 1250, 580), bumps: [[500, 250, 32], [500, 450, 32], [700, 350, 36], [900, 230, 32], [900, 470, 32]], tee: [250, 350], cup: [1150, 350] },
  { par: 2, name: "Sand trap", out: RR(150, 200, 1250, 500), sand: [RR(620, 200, 820, 420)], tee: [250, 350], cup: [1150, 350] },
  { par: 3, name: "Water", out: RR(150, 100, 1250, 600), water: [RR(520, 100, 880, 470)], tee: [250, 220], cup: [1150, 220] },
  { par: 3, name: "Windmill", out: RR(150, 250, 1250, 450), walls: [RR(690, 250, 710, 312), RR(690, 388, 710, 450)], mill: { x: 590, y: 350, len: 92, speed: 1.1 }, tee: [250, 350], cup: [1100, 350] },
  { par: 3, name: "Hillside", out: RR(150, 150, 1250, 550), slopes: [{ r: [480, 150, 920, 550], f: [0, 260] }], tee: [250, 350], cup: [1150, 230] },
  { par: 3, name: "The fort", out: RR(150, 90, 1250, 610), walls: [RR(890, 230, 910, 470), RR(890, 210, 1110, 230), RR(890, 470, 1110, 490)], tee: [250, 350], cup: [1010, 350] },
];
const inRect = (x, y, r) => x >= r[0][0] && x <= r[2][0] && y >= r[0][1] && y <= r[2][1];
const holeSegs = (H) => { const out = []; for (const poly of [H.out, ...(H.walls || [])]) poly.forEach((p, i) => { const q = poly[(i + 1) % poly.length]; out.push([p[0], p[1], q[0], q[1]]); }); return out; };
class MiniGolf {
  constructor(card) {
    this.card = card; const s = store.get("golf", null);
    if (s?.players) Object.assign(this, s); else this.start(false);
    this.aim = null; this.moving = false; this.t0 = performance.now();
  }
  start(two) {
    const n = two ? 2 : 1;
    Object.assign(this, { two, hole: 0, p: 0, done: false, players: Array.from({ length: n }, () => ({ card: [], x: 0, y: 0, strokes: 0, sunk: false })) });
    this.tee(); this.save();
  }
  tee() { const [x, y] = HOLES[this.hole].tee; this.players.forEach((pl, i) => Object.assign(pl, { x, y: y + (this.two ? (i ? 14 : -14) : 0), strokes: 0, sunk: false })); this.p = 0; this.note = ""; }
  save() { const { two, hole, p, done, players, note, between } = this; store.set("golf", { two, hole, p, done, players, note, between }); }
  destroy() { cancelAnimationFrame(this._raf); clearTimeout(this._nextT); this._gone = true; }
  acts() { return [{ id: "one", label: "1 player", on: !this.two }, { id: "two", label: "2 players", on: this.two }, { id: "new", label: "New round" }]; }
  boards() { return ["golf"]; }
  act(id) { if (this.moving) return; clearTimeout(this._nextT); this.start(id === "new" ? this.two : id === "two"); this.card.acts(); this.draw(); }
  get H() { return HOLES[this.hole]; }
  name(i) { return this.two ? `Player ${i + 1}` : "You"; }
  draw() {
    this.card.stage(`<div class="cvw"><canvas width="1440" height="740"></canvas></div><div class="side gside">${this.sideHtml()}</div>`);
    this.cv = this.card.root.querySelector("canvas"); this.g = this.cv.getContext("2d"); this.bg = null; this.segs = holeSegs(this.H); this.bind(); this.loop(); this.status();
  }
  sideHtml() {
    const tot = (pl) => pl.card.reduce((a, b) => a + b, 0) + (this.done ? 0 : 0), parTot = HOLES.reduce((a, h) => a + h.par, 0);
    const cell = (v, i) => `<td class="${i === this.hole && !this.done ? "cur" : ""}">${v ?? ""}</td>`;
    return `<div class="big">${this.done ? "Round over" : `Hole ${this.hole + 1}: ${esc(this.H.name)}`}</div><div class="info">${this.done ? "" : `Par ${this.H.par}`}</div>
      <table class="gcard"><tr><th></th>${HOLES.map((_, i) => `<th>${i + 1}</th>`).join("")}<th>Tot</th></tr><tr><td>Par</td>${HOLES.map((h, i) => cell(h.par, i)).join("")}<td>${parTot}</td></tr>
      ${this.players.map((pl, j) => `<tr class="${j === this.p && !this.done ? "me" : ""}"><td>${this.two ? `P${j + 1}` : "You"}</td>${HOLES.map((_, i) => cell(pl.card[i] ?? (i === this.hole && pl.strokes ? `(${pl.strokes})` : ""), i)).join("")}<td>${tot(pl) || ""}</td></tr>`).join("")}</table>
      <div class="info pnote">${esc(this.note || "")}</div>
      ${this.between ? `<button class="pill on" data-golf="next">${this.hole === HOLES.length - 1 ? "See the result" : "Next hole"}</button>` : this.done ? `<button class="pill on" data-golf="again">Play again</button>` : ""}
      <div class="info">Pull back from the ball and let go to putt. Sand slows you down; water costs a stroke.</div>`;
  }
  side() { const el = this.card.root.querySelector(".gside"); if (el) el.innerHTML = this.sideHtml(); }
  status() {
    if (this.done) { const t = this.players.map((pl) => pl.card.reduce((a, b) => a + b, 0)); this.card.msg(this.two ? (t[0] === t[1] ? `Tied at ${t[0]}` : `🎉 Player ${t[0] < t[1] ? 1 : 2} wins, ${Math.min(...t)} to ${Math.max(...t)}`) : `Round over: ${t[0]} strokes`); return; }
    const pl = this.players[this.p]; this.card.msg(this.between ? `Hole ${this.hole + 1} done` : `${this.two ? `Player ${this.p + 1}` : "Your"}${this.two ? "'s" : ""} shot · stroke ${pl.strokes + 1}`);
  }
  millSegs() {
    const m = this.H.mill; if (!m) return []; const a = ((performance.now() - this.t0) / 1000) * m.speed, out = [];
    for (const k of [0, Math.PI / 2]) { const c = Math.cos(a + k) * m.len, s = Math.sin(a + k) * m.len; out.push([m.x - c, m.y - s, m.x + c, m.y + s]); }
    return out;
  }
  background() {
    const H = this.H, { OX, OY } = GOLF, c = document.createElement("canvas"); c.width = 1440; c.height = 740; const g = c.getContext("2d");
    g.fillStyle = "#14321f"; g.fillRect(0, 0, c.width, c.height);
    const path = (poly) => { g.beginPath(); poly.forEach(([x, y], i) => (i ? g.lineTo(OX + x, OY + y) : g.moveTo(OX + x, OY + y))); g.closePath(); };
    path(H.out); g.strokeStyle = "#8b5a2b"; g.lineWidth = 26; g.lineJoin = "round"; g.stroke();
    path(H.out); g.fillStyle = "#2f9e44"; g.fill();
    g.save(); path(H.out); g.clip(); g.fillStyle = "rgba(255,255,255,.04)"; for (let x = 0; x < 1440; x += 80) g.fillRect(x, 0, 40, 740); g.restore();
    for (const s of H.slopes || []) {
      const [x0, y0, x1, y1] = s.r; g.fillStyle = "rgba(255,255,255,.08)"; g.fillRect(OX + x0, OY + y0, x1 - x0, y1 - y0);
      g.strokeStyle = "rgba(255,255,255,.35)"; g.lineWidth = 3; const L = Math.hypot(...s.f), ux = s.f[0] / L, uy = s.f[1] / L;
      for (let x = x0 + 40; x < x1; x += 90) for (let y = y0 + 40; y < y1; y += 90) { const cx = OX + x, cy = OY + y; g.beginPath(); g.moveTo(cx - ux * 18, cy - uy * 18); g.lineTo(cx + ux * 18, cy + uy * 18); g.lineTo(cx + ux * 8 - uy * 8, cy + uy * 8 + ux * 8); g.moveTo(cx + ux * 18, cy + uy * 18); g.lineTo(cx + ux * 8 + uy * 8, cy + uy * 8 - ux * 8); g.stroke(); }
    }
    for (const r of H.sand || []) { path(r); g.fillStyle = "#e8d49a"; g.fill(); g.fillStyle = "rgba(150,110,40,.25)"; for (let i = 0; i < 160; i++) { const x = r[0][0] + Math.random() * (r[2][0] - r[0][0]), y = r[0][1] + Math.random() * (r[2][1] - r[0][1]); g.fillRect(OX + x, OY + y, 2, 2); } }
    for (const r of H.water || []) { path(r); g.fillStyle = "#2563eb"; g.fill(); g.strokeStyle = "rgba(255,255,255,.35)"; g.lineWidth = 2; for (let y = r[0][1] + 30; y < r[2][1]; y += 40) { g.beginPath(); for (let x = r[0][0] + 10; x < r[2][0] - 10; x += 8) g.lineTo(OX + x, OY + y + Math.sin(x / 14) * 4); g.stroke(); } }
    for (const w of H.walls || []) { path(w); g.fillStyle = "#8b5a2b"; g.fill(); g.strokeStyle = "#5b3418"; g.lineWidth = 3; g.stroke(); }
    for (const [x, y, r] of H.bumps || []) { g.fillStyle = "#dc2626"; g.beginPath(); g.arc(OX + x, OY + y, r, 0, 7); g.fill(); g.strokeStyle = "#fff"; g.lineWidth = 4; g.beginPath(); g.arc(OX + x, OY + y, r - 7, 0, 7); g.stroke(); }
    if (H.mill) { g.fillStyle = "#b45309"; g.fillRect(OX + H.mill.x - 16, OY + H.mill.y - 16, 32, 32); }
    const [tx, ty] = H.tee; g.fillStyle = "rgba(255,255,255,.18)"; g.fillRect(OX + tx - 26, OY + ty - 40, 52, 80);
    const [cx, cy] = H.cup; g.fillStyle = "#0b0b0b"; g.beginPath(); g.arc(OX + cx, OY + cy, GOLF.CUP, 0, 7); g.fill();
    return c;
  }
  paint() {
    const g = this.g; if (!g) return; const { OX, OY, R } = GOLF, H = this.H;
    if (!this.bg) this.bg = this.background(); g.drawImage(this.bg, 0, 0);
    g.strokeStyle = "#fde68a"; g.lineWidth = 12; g.lineCap = "round"; for (const s of this.millSegs()) { g.beginPath(); g.moveTo(OX + s[0], OY + s[1]); g.lineTo(OX + s[2], OY + s[3]); g.stroke(); } g.lineCap = "butt";
    const [cx, cy] = H.cup; g.strokeStyle = "#e5e7eb"; g.lineWidth = 3; g.beginPath(); g.moveTo(OX + cx, OY + cy); g.lineTo(OX + cx, OY + cy - 70); g.stroke();
    g.fillStyle = "#ef4444"; g.beginPath(); g.moveTo(OX + cx, OY + cy - 70); g.lineTo(OX + cx + 34, OY + cy - 60); g.lineTo(OX + cx, OY + cy - 50); g.fill();
    this.players.forEach((pl, i) => {
      if (pl.sunk) return; const me = i === this.p; g.globalAlpha = me || this.moving ? 1 : 0.45;
      g.fillStyle = "rgba(0,0,0,.3)"; g.beginPath(); g.arc(OX + pl.x + 2, OY + pl.y + 3, R, 0, 7); g.fill();
      g.fillStyle = i ? "#facc15" : "#ffffff"; g.beginPath(); g.arc(OX + pl.x, OY + pl.y, R, 0, 7); g.fill(); g.strokeStyle = "rgba(0,0,0,.35)"; g.lineWidth = 1.5; g.stroke(); g.globalAlpha = 1;
    });
    const a = this.aim, pl = this.players[this.p];
    if (a && a.dx != null && pl && !pl.sunk) {
      const L = 40 + a.p * 300; g.strokeStyle = "rgba(255,255,255,.85)"; g.lineWidth = 3; g.setLineDash([4, 10]); g.lineCap = "round";
      g.beginPath(); g.moveTo(OX + pl.x, OY + pl.y); g.lineTo(OX + pl.x + a.dx * L, OY + pl.y + a.dy * L); g.stroke(); g.setLineDash([]); g.lineCap = "butt";
      powerBar(g, 40, 700, a.p);
    }
  }
  loop() {   // the windmill keeps turning between shots; otherwise the picture only changes while the ball moves
    cancelAnimationFrame(this._raf);
    const tick = () => { if (this._gone) return; if (!this.moving) this.paint(); if (this.H.mill && !this.moving) this._raf = requestAnimationFrame(tick); };
    tick();
  }
  canAim() { return !this.moving && !this.done && !this.between && !this.players[this.p].sunk; }
  bind() {
    const cv = this.cv, { OX, OY } = GOLF;
    cv.onpointerdown = (e) => { if (!this.canAim()) return; const [px, py] = toCanvas(cv, e), x = px - OX, y = py - OY, pl = this.players[this.p]; cv.setPointerCapture(e.pointerId); this.aim = aimFrom(pl.x, pl.y, { sx: x, sy: y, x, y }); this.paint(); };
    cv.onpointermove = (e) => { const a = this.aim; if (!a) return; const [px, py] = toCanvas(cv, e), pl = this.players[this.p]; a.x = px - OX; a.y = py - OY; aimFrom(pl.x, pl.y, a); this.paint(); };
    cv.onpointerup = () => { const a = this.aim; this.aim = null; if (a && a.p > 0.03 && a.dx != null) this.putt(a.dx, a.dy, a.p); else this.paint(); };
    cv.onpointercancel = () => { this.aim = null; this.paint(); };
  }
  putt(dx, dy, p) {
    const pl = this.players[this.p], v = Math.max(0.05, p) ** 1.2 * GOLF.MAXV;
    this.ball = { x: pl.x, y: pl.y, vx: dx * v, vy: dy * v }; this.from = [pl.x, pl.y]; pl.strokes++; this.moving = true; this.rest = 0; this.note = "";
    this.side(); this.status(); cancelAnimationFrame(this._raf); this._last = performance.now(); this._raf = requestAnimationFrame((t) => this.step(t));
  }
  step(t) {
    if (this._gone) return;
    const { R, DEC, SAND, CUP } = GOLF, H = this.H, b = this.ball, pl = this.players[this.p], dt = Math.min(1 / 30, (t - this._last) / 1000); this._last = t;
    const n = Math.max(1, Math.ceil((Math.hypot(b.vx, b.vy) * dt) / (R * 0.4))), h = dt / n; let result = null;
    for (let k = 0; k < n && !result; k++) {
      for (const s of H.slopes || []) { const [x0, y0, x1, y1] = s.r; if (b.x > x0 && b.x < x1 && b.y > y0 && b.y < y1) { b.vx += s.f[0] * h; b.vy += s.f[1] * h; } }
      b.x += b.vx * h; b.y += b.vy * h;
      for (const s of this.segs) PH.seg(b, s[0], s[1], s[2], s[3], R, 0.72);
      for (const s of this.millSegs()) PH.seg(b, s[0], s[1], s[2], s[3], R + 5, 0.8);
      for (const [x, y, r] of H.bumps || []) { const dx = b.x - x, dy = b.y - y, d = Math.hypot(dx, dy); if (d < r + R && d > 0) { const nx = dx / d, ny = dy / d; b.x = x + nx * (r + R); b.y = y + ny * (r + R); const vn = b.vx * nx + b.vy * ny; if (vn < 0) { b.vx -= 2.1 * vn * nx; b.vy -= 2.1 * vn * ny; } } }
      const sp = Math.hypot(b.vx, b.vy), dc = Math.hypot(b.x - H.cup[0], b.y - H.cup[1]);
      if (dc < CUP - 2 && sp < 600) { result = "in"; break; }
      if (dc < CUP && sp < 900) { b.vx += ((H.cup[0] - b.x) / dc) * 900 * h; b.vy += ((H.cup[1] - b.y) / dc) * 900 * h; }   // the lip pulls a slow ball in
      if ((H.water || []).some((r) => inRect(b.x, b.y, r))) { result = "water"; break; }
      PH.roll(b, (H.sand || []).some((r) => inRect(b.x, b.y, r)) ? SAND : DEC, h);
    }
    pl.x = b.x; pl.y = b.y;
    const onSlope = (H.slopes || []).some((s) => b.x > s.r[0] && b.x < s.r[2] && b.y > s.r[1] && b.y < s.r[3]);
    if (!result && Math.hypot(b.vx, b.vy) < 12) { this.rest += dt; if (!onSlope || this.rest > 1.2) result = "stop"; } else if (!result) this.rest = 0;
    this.paint();
    if (!result) { this._raf = requestAnimationFrame((x) => this.step(x)); return; }
    this.moving = false;
    if (result === "in") { pl.sunk = true; pl.x = H.cup[0]; pl.y = H.cup[1]; const d = pl.strokes - H.par; this.note = `${this.name(this.p)}: in ${pl.strokes}! ${pl.strokes === 1 ? "Hole in one! 🎉" : d < 0 ? "Under par 🎉" : d === 0 ? "Par" : `${d} over par`}`; }
    else if (result === "water") { pl.strokes++; [pl.x, pl.y] = this.from; this.note = "Splash! One stroke penalty."; }
    if (!pl.sunk && pl.strokes >= GOLF.MAXS) { pl.sunk = true; this.note = `${this.name(this.p)} picks up at ${GOLF.MAXS}.`; }
    this.next();
  }
  next() {
    const left = this.players.map((pl, i) => (pl.sunk ? -1 : i)).filter((i) => i >= 0);
    if (!left.length) {   // everyone is in: write the card
      this.players.forEach((pl) => (pl.card[this.hole] = pl.strokes)); this.between = true; this.save(); this.side(); this.status(); this.loop();
      this._nextT = setTimeout(() => this.nextHole(), 6000); return;
    }
    this.p = left.find((i) => i > this.p) ?? left[0]; this.save(); this.side(); this.status(); this.loop();
  }
  nextHole() {
    clearTimeout(this._nextT); if (!this.between) return; this.between = false;
    if (this.hole === HOLES.length - 1) {
      this.done = true; this.save(); this.side(); this.status();
      if (!this.two) { const t = this.players[0].card.reduce((a, b) => a + b, 0); this.card.highScore("golf", t, `par ${HOLES.reduce((a, h) => a + h.par, 0)}`, () => this.draw()); }
      return;
    }
    this.hole++; this.tee(); this.save(); this.draw();
  }
  click(e) {
    const b = e.target.closest("[data-golf]"); if (!b) return;
    if (b.dataset.golf === "next") this.nextHole(); else if (b.dataset.golf === "again") { this.start(this.two); this.draw(); }
  }
}

/* ───────── Chess: full rules, 2 players or against the wall at three levels ─────────
   chessCore() is self-contained (no outside names) so the same source also runs in a Web Worker, where the wall thinks
   without freezing the screen. Squares: 0 = a8 … 63 = h1. Pieces: 1 pawn 2 knight 3 bishop 4 rook 5 queen 6 king,
   positive white, negative black. */
function chessCore() {
  const ROW = (s) => s >> 3, COL = (s) => s & 7;
  const DIRS = [[0, -1], [0, 1], [-1, 0], [1, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]];
  const RAYS = [], KN = [], KG = [];
  for (let s = 0; s < 64; s++) {
    const c = COL(s), r = ROW(s); RAYS[s] = DIRS.map(([dc, dr]) => { const out = []; for (let x = c + dc, y = r + dr; x >= 0 && x < 8 && y >= 0 && y < 8; x += dc, y += dr) out.push(y * 8 + x); return out; });
    KN[s] = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]].filter(([dc, dr]) => c + dc >= 0 && c + dc < 8 && r + dr >= 0 && r + dr < 8).map(([dc, dr]) => (r + dr) * 8 + c + dc);
    KG[s] = DIRS.filter(([dc, dr]) => c + dc >= 0 && c + dc < 8 && r + dr >= 0 && r + dr < 8).map(([dc, dr]) => (r + dr) * 8 + c + dc);
  }
  const CR = new Array(64).fill(15); CR[60] = 12; CR[56] = 13; CR[63] = 14; CR[4] = 3; CR[0] = 7; CR[7] = 11;
  const VAL = [0, 100, 320, 330, 500, 900, 0];
  const PST = [null,   // white's view, a8 first (simplified evaluation tables, after Tomasz Michniewski)
    [0, 0, 0, 0, 0, 0, 0, 0, 50, 50, 50, 50, 50, 50, 50, 50, 10, 10, 20, 30, 30, 20, 10, 10, 5, 5, 10, 25, 25, 10, 5, 5, 0, 0, 0, 20, 20, 0, 0, 0, 5, -5, -10, 0, 0, -10, -5, 5, 5, 10, 10, -20, -20, 10, 10, 5, 0, 0, 0, 0, 0, 0, 0, 0],
    [-50, -40, -30, -30, -30, -30, -40, -50, -40, -20, 0, 0, 0, 0, -20, -40, -30, 0, 10, 15, 15, 10, 0, -30, -30, 5, 15, 20, 20, 15, 5, -30, -30, 0, 15, 20, 20, 15, 0, -30, -30, 5, 10, 15, 15, 10, 5, -30, -40, -20, 0, 5, 5, 0, -20, -40, -50, -40, -30, -30, -30, -30, -40, -50],
    [-20, -10, -10, -10, -10, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 10, 10, 5, 0, -10, -10, 5, 5, 10, 10, 5, 5, -10, -10, 0, 10, 10, 10, 10, 0, -10, -10, 10, 10, 10, 10, 10, 10, -10, -10, 5, 0, 0, 0, 0, 5, -10, -20, -10, -10, -10, -10, -10, -10, -20],
    [0, 0, 0, 0, 0, 0, 0, 0, 5, 10, 10, 10, 10, 10, 10, 5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, 0, 0, 0, 5, 5, 0, 0, 0],
    [-20, -10, -10, -5, -5, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 5, 5, 5, 0, -10, -5, 0, 5, 5, 5, 5, 0, -5, 0, 0, 5, 5, 5, 5, 0, -5, -10, 5, 5, 5, 5, 5, 0, -10, -10, 0, 5, 0, 0, 0, 0, -10, -20, -10, -10, -5, -5, -10, -10, -20],
    [-30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -20, -30, -30, -40, -40, -30, -30, -20, -10, -20, -20, -20, -20, -20, -20, -10, 20, 20, 0, 0, 0, 0, 20, 20, 20, 30, 10, 0, 0, 10, 30, 20],
  ];
  const KEND = [-50, -40, -30, -20, -20, -30, -40, -50, -30, -20, -10, 0, 0, -10, -20, -30, -30, -10, 20, 30, 30, 20, -10, -30, -30, -10, 30, 40, 40, 30, -10, -30, -30, -10, 30, 40, 40, 30, -10, -30, -30, -10, 20, 30, 30, 20, -10, -30, -30, -30, 0, 0, 0, 0, -30, -30, -50, -30, -30, -30, -30, -30, -30, -50];
  const START = { b: [-4, -2, -3, -5, -6, -3, -2, -4, -1, -1, -1, -1, -1, -1, -1, -1, ...new Array(32).fill(0), 1, 1, 1, 1, 1, 1, 1, 1, 4, 2, 3, 5, 6, 3, 2, 4], side: 1, castle: 15, ep: -1, half: 0, full: 1 };
  class Pos {
    constructor(s = START) { this.b = Int8Array.from(s.b); Object.assign(this, { side: s.side, castle: s.castle, ep: s.ep, half: s.half, full: s.full }); this.k = [this.b.indexOf(6), this.b.indexOf(-6)]; this.st = []; }
    state() { return { b: Array.from(this.b), side: this.side, castle: this.castle, ep: this.ep, half: this.half, full: this.full }; }
    key() { return this.b.join("") + this.side + this.castle + this.ep; }
    kingSq(side) { return this.k[side === 1 ? 0 : 1]; }
    inCheck(side = this.side) { return this.attacked(this.kingSq(side), -side); }
    illegal() { return this.attacked(this.kingSq(-this.side), this.side); }   // after make(): is the mover's own king hit?
    attacked(sq, by) {
      const b = this.b, f = sq & 7;
      if (by === 1) { if (f < 7 && b[sq + 9] === 1) return true; if (f > 0 && b[sq + 7] === 1) return true; }
      else { if (f > 0 && b[sq - 9] === -1) return true; if (f < 7 && b[sq - 7] === -1) return true; }
      for (const t of KN[sq]) if (b[t] === 2 * by) return true;
      for (const t of KG[sq]) if (b[t] === 6 * by) return true;
      for (let d = 0; d < 8; d++) for (const t of RAYS[sq][d]) {
        const p = b[t]; if (!p) continue;
        if (p === 5 * by || p === (d < 4 ? 4 : 3) * by) return true; break;
      }
      return false;
    }
    gen(caps) {
      const b = this.b, s = this.side, out = [];
      const add = (f, t, pc, fl = 0, pr = 0, cap = b[t]) => out.push({ f, t, pc, cap, fl, pr });
      for (let f = 0; f < 64; f++) {
        const pc = b[f]; if (!pc || (pc > 0) !== (s > 0)) continue; const a = pc * s;
        if (a === 1) {
          const dir = s === 1 ? -8 : 8, last = s === 1 ? 0 : 7, t = f + dir, prom = ROW(t) === last;
          if (!b[t]) { if (prom) for (const pr of [5, 4, 3, 2]) add(f, t, pc, 0, pr); else if (!caps) { add(f, t, pc); if (ROW(f) === (s === 1 ? 6 : 1) && !b[t + dir]) add(f, t + dir, pc, 4); } }
          for (const dc of [-1, 1]) {
            if (COL(f) + dc < 0 || COL(f) + dc > 7) continue; const x = t + dc;
            if (b[x] && (b[x] > 0) !== (s > 0)) { if (prom) for (const pr of [5, 4, 3, 2]) add(f, x, pc, 0, pr); else add(f, x, pc); }
            else if (x === this.ep) add(f, x, pc, 1, 0, -s);
          }
        } else if (a === 2 || a === 6) {
          for (const t of (a === 2 ? KN : KG)[f]) { const p = b[t]; if (!p) { if (!caps) add(f, t, pc); } else if ((p > 0) !== (s > 0)) add(f, t, pc); }
          if (a === 6 && !caps) {
            const o = -s;
            if (s === 1 && f === 60) {
              if (this.castle & 1 && !b[61] && !b[62] && b[63] === 4 && !this.attacked(60, o) && !this.attacked(61, o) && !this.attacked(62, o)) add(60, 62, pc, 2);
              if (this.castle & 2 && !b[59] && !b[58] && !b[57] && b[56] === 4 && !this.attacked(60, o) && !this.attacked(59, o) && !this.attacked(58, o)) add(60, 58, pc, 2);
            } else if (s === -1 && f === 4) {
              if (this.castle & 4 && !b[5] && !b[6] && b[7] === -4 && !this.attacked(4, o) && !this.attacked(5, o) && !this.attacked(6, o)) add(4, 6, pc, 2);
              if (this.castle & 8 && !b[3] && !b[2] && !b[1] && b[0] === -4 && !this.attacked(4, o) && !this.attacked(3, o) && !this.attacked(2, o)) add(4, 2, pc, 2);
            }
          }
        } else {
          for (let d = a === 3 ? 4 : 0, e = a === 4 ? 4 : 8; d < e; d++) for (const t of RAYS[f][d]) {
            const p = b[t]; if (!p) { if (!caps) add(f, t, pc); continue; } if ((p > 0) !== (s > 0)) add(f, t, pc); break;
          }
        }
      }
      return out;
    }
    legal() { return this.gen(false).filter((m) => { this.make(m); const bad = this.illegal(); this.unmake(m); return !bad; }); }
    make(m) {
      const b = this.b, s = this.side; this.st.push([this.castle, this.ep, this.half]);
      b[m.f] = 0; if (m.fl & 1) b[m.t + (s === 1 ? 8 : -8)] = 0; b[m.t] = m.pr ? m.pr * s : m.pc;
      if (m.fl & 2) { if (m.t === 62) { b[63] = 0; b[61] = 4; } else if (m.t === 58) { b[56] = 0; b[59] = 4; } else if (m.t === 6) { b[7] = 0; b[5] = -4; } else { b[0] = 0; b[3] = -4; } }
      if (m.pc === 6) this.k[0] = m.t; else if (m.pc === -6) this.k[1] = m.t;
      this.castle &= CR[m.f] & CR[m.t]; this.ep = m.fl & 4 ? (m.f + m.t) >> 1 : -1;
      this.half = m.pc === 1 || m.pc === -1 || m.cap ? 0 : this.half + 1; if (s === -1) this.full++; this.side = -s;
    }
    unmake(m) {
      const b = this.b, s = -this.side; this.side = s; [this.castle, this.ep, this.half] = this.st.pop(); if (s === -1) this.full--;
      b[m.f] = m.pc; if (m.fl & 1) { b[m.t] = 0; b[m.t + (s === 1 ? 8 : -8)] = m.cap; } else b[m.t] = m.cap;
      if (m.fl & 2) { if (m.t === 62) { b[61] = 0; b[63] = 4; } else if (m.t === 58) { b[59] = 0; b[56] = 4; } else if (m.t === 6) { b[5] = 0; b[7] = -4; } else { b[3] = 0; b[0] = -4; } }
      if (m.pc === 6) this.k[0] = m.f; else if (m.pc === -6) this.k[1] = m.f;
    }
    eval() {   // material + square tables, from the side to move's point of view
      const b = this.b; let sc = 0, mat = 0, kw = 0, kb = 0;
      for (let s = 0; s < 64; s++) {
        const p = b[s]; if (!p) continue; const a = p > 0 ? p : -p, i = p > 0 ? s : s ^ 56;
        if (a === 6) { if (p > 0) kw = i; else kb = i; continue; }
        if (a > 1) mat += VAL[a]; sc += (p > 0 ? 1 : -1) * (VAL[a] + PST[a][i]);
      }
      const K = mat <= 2600 ? KEND : PST[6]; sc += K[kw] - K[kb];
      return sc * this.side;
    }
  }
  const NAMES = "abcdefgh", sqName = (s) => NAMES[COL(s)] + (8 - ROW(s));
  function san(p, m, legal) {
    let out;
    if (m.fl & 2) out = COL(m.t) === 6 ? "O-O" : "O-O-O";
    else {
      const a = Math.abs(m.pc), cap = m.cap || m.fl & 1; out = a === 1 ? (cap ? NAMES[COL(m.f)] : "") : " NBRQK"[a - 1];
      if (a > 1) {
        const oth = legal.filter((x) => x.pc === m.pc && x.t === m.t && x.f !== m.f);
        if (oth.length) out += oth.every((x) => COL(x.f) !== COL(m.f)) ? NAMES[COL(m.f)] : oth.every((x) => ROW(x.f) !== ROW(m.f)) ? 8 - ROW(m.f) : sqName(m.f);
      }
      out += (cap ? "x" : "") + sqName(m.t) + (m.pr ? "=" + " NBRQ"[m.pr - 1] : "");
    }
    p.make(m); if (p.inCheck()) out += p.legal().length ? "+" : "#"; p.unmake(m);
    return out;
  }
  // Levels: 1 looks one move ahead and picks loosely, 2 looks two moves ahead and finishes the captures, 3 thinks for
  // up to ~1.8 s (usually 4–5 moves deep on the Pi).
  const LEVELS = [null, { d: 1, q: false, noise: 150 }, { d: 2, q: true, noise: 30 }, { d: 6, q: true, noise: 0, ms: 1800 }];
  function search(p, level) {
    const cfg = LEVELS[level] || LEVELS[2], MATE = 100000, t0 = performance.now(); let nodes = 0, stop = false;
    const score = (m) => (m.cap ? 10 * VAL[Math.abs(m.cap) || 1] - VAL[Math.abs(m.pc)] / 10 + 1000 : 0) + (m.pr ? 800 * (m.pr === 5) : 0);
    const order = (ms) => ms.sort((a, b) => score(b) - score(a));
    const tick = () => { if ((++nodes & 1023) === 0 && cfg.ms && performance.now() - t0 > cfg.ms) stop = true; return stop; };
    function q(alpha, beta, depth) {
      if (tick()) return 0; const sp = p.eval(); if (sp >= beta || depth > 8) return sp; if (sp > alpha) alpha = sp;
      for (const m of order(p.gen(true))) { p.make(m); if (p.illegal()) { p.unmake(m); continue; } const s = -q(-beta, -alpha, depth + 1); p.unmake(m); if (stop) return 0; if (s >= beta) return s; if (s > alpha) alpha = s; }
      return alpha;
    }
    function nega(depth, alpha, beta, ply) {
      const chk = p.inCheck(); if (chk && ply < 10) depth++;
      if (depth <= 0) return cfg.q ? q(alpha, beta, 0) : p.eval();
      if (tick()) return 0; let best = -Infinity, n = 0;
      for (const m of order(p.gen(false))) {
        p.make(m); if (p.illegal()) { p.unmake(m); continue; } n++;
        const s = -nega(depth - 1, -beta, -alpha, ply + 1); p.unmake(m); if (stop) return 0;
        if (s > best) best = s; if (s > alpha) alpha = s; if (alpha >= beta) break;
      }
      return n ? best : chk ? -MATE + ply : 0;
    }
    let root = order(p.legal()); if (!root.length) return null; if (root.length === 1) return root[0];
    let best = root[0], scores = new Map();
    for (let d = 1; d <= cfg.d; d++) {
      const sc = new Map(); let alpha = -Infinity;
      for (const m of root) {
        p.make(m); const s = -nega(d - 1, -Infinity, cfg.noise ? Infinity : -alpha, 1); p.unmake(m);
        if (stop) break; sc.set(m, s); if (s > alpha) alpha = s;
      }
      if (stop && sc.size < root.length) { if (sc.size) { const top = [...sc].sort((a, b) => b[1] - a[1])[0]; if (top[1] > (scores.get(best) ?? -Infinity)) best = top[0]; } break; }
      scores = sc; root = [...root].sort((a, b) => sc.get(b) - sc.get(a)); best = root[0];
      if (sc.get(best) > MATE - 100) break;   // found a mate
    }
    if (cfg.noise) { let top = -Infinity; for (const m of root) { const v = (scores.get(m) ?? -Infinity) + Math.random() * cfg.noise; if (v > top) { top = v; best = m; } } }
    return best;
  }
  return { Pos, START, san, search, sqName };
}
const CH = chessCore();
const CH_GLYPH = ["", "♟", "♞", "♝", "♜", "♛", "♚"].map((g) => g && g + "\uFE0E");
const CH_LEVEL = ["", "Easy", "Medium", "Hard"];
class Chess {
  constructor(card) {
    this.card = card; const s = store.get("chess", null);
    if (s?.hist?.length) Object.assign(this, s); else { this.lvl = 1; this.two = false; this.reset(); }
    this.you ??= 1; this.pos = new CH.Pos(this.hist[this.hist.length - 1]); this.legal = this.pos.legal(); this.sel = -1; this.token = 0;
  }
  reset() { Object.assign(this, { hist: [CH.START], sans: [], mv: [], over: null, hsDone: false }); }
  save() { const { lvl, two, you, hist, sans, mv, over, hsDone } = this; store.set("chess", { lvl, two, you, hist, sans, mv, over, hsDone }); }
  destroy() { this._gone = true; this.token++; clearTimeout(this._t); this.worker?.terminate(); }
  acts() { return [1, 2, 3].map((n) => ({ id: "l" + n, label: CH_LEVEL[n], on: !this.two && this.lvl === n })).concat(this.two ? [] : [{ id: "side", label: this.you > 0 ? "You: White" : "You: Black" }], [{ id: "two", label: "2 players", on: this.two }, { id: "undo", label: "Undo" }, { id: "new", label: "New game" }]); }
  boards() { const b = "chess-" + this.lvl; return [b, ...["chess-1", "chess-2", "chess-3"].filter((x) => x !== b)]; }
  act(id) {
    if (id === "undo") return this.undo();
    if (id[0] === "l") { this.two = false; this.lvl = +id[1]; } else if (id === "two") this.two = true; else if (id === "side") this.you = -this.you;
    this.newGame(); this.card.acts();
  }
  newGame() { this.token++; this.reset(); this.pos = new CH.Pos(); this.legal = this.pos.legal(); this.sel = -1; this.thinking = false; this.save(); this.draw(); }
  wallTurn() { return !this.two && this.pos.side === -this.you; }
  flip() { return !this.two && this.you < 0; }   // playing black: black at the bottom
  undo() {
    if (this.hist.length < 2) return;
    this.token++; this.thinking = false;
    const n = !this.two && this.pos.side === this.you ? 2 : 1;   // take back the wall's reply and your move
    if (this.hist.length - n < 1) return;
    this.hist.length -= n; this.sans.length -= n; this.mv.length -= n; this.over = null;
    this.pos = new CH.Pos(this.hist[this.hist.length - 1]); this.legal = this.pos.legal(); this.sel = -1; this.save(); this.render();
    if (this.wallTurn()) this.think();
  }
  draw() {
    this.card.stage(`<div class="chw"><div class="chb"></div></div><div class="side gside chside"></div>`);
    this.render(); if (this.wallTurn() && !this.over) this.think();
  }
  render() {
    const root = this.card.root, bd = root.querySelector(".chb"); if (!bd) return;
    const p = this.pos, last = this.mv[this.mv.length - 1], chk = p.inCheck() ? p.kingSq(p.side) : -1;
    const tg = new Map(); if (this.sel >= 0) for (const m of this.legal) if (m.f === this.sel) tg.set(m.t, m.cap || m.fl & 1);
    let h = "";
    const fl = this.flip();
    for (let d = 0; d < 64; d++) {
      const s = fl ? 63 - d : d, pc = p.b[s], r = s >> 3, c = s & 7, dr = d >> 3, dc = d & 7, cls = ["sq", (r + c) % 2 ? "d" : "l"];
      if (last && (s === last[0] || s === last[1])) cls.push("last"); if (s === this.sel) cls.push("sel"); if (s === chk) cls.push("chk");
      if (tg.has(s)) cls.push(tg.get(s) ? "tgc" : "tg");
      h += `<div class="${cls.join(" ")}" data-sq="${s}">${dc === 0 ? `<i class="crd r">${8 - r}</i>` : ""}${dr === 7 ? `<i class="crd f">${"abcdefgh"[c]}</i>` : ""}${pc ? `<span class="pc ${pc > 0 ? "cw" : "cb"}">${CH_GLYPH[Math.abs(pc)]}</span>` : ""}</div>`;
    }
    bd.innerHTML = h + (this.promo ? `<div class="chpromo">${[5, 4, 3, 2].map((pr) => `<button data-pr="${pr}"><span class="pc ${p.side > 0 ? "cw" : "cb"}">${CH_GLYPH[pr]}</span></button>`).join("")}</div>` : "");
    const side = root.querySelector(".chside"); if (side) { side.innerHTML = this.sideHtml(); const ml = side.querySelector(".chmoves"); if (ml) ml.scrollTop = ml.scrollHeight; }
    this.status();
  }
  name(c) { const col = c > 0 ? "White" : "Black"; return this.two ? col : c === this.you ? `You · ${col}` : `The wall · ${CH_LEVEL[this.lvl]}`; }
  sideHtml() {
    const cnt = (v) => this.pos.b.filter((x) => x === v).length, full = [0, 8, 2, 2, 2, 1];
    const took = (c) => [5, 4, 3, 2, 1].map((a) => CH_GLYPH[a].repeat(Math.max(0, full[a] - cnt(-c * a)))).join("");   // pieces of the other colour gone
    const row = (c) => `<div class="prow ${this.pos.side === c && !this.over ? "on" : ""}"><b>${esc(this.name(c))}</b><div class="chtook ${c > 0 ? "cb" : "cw"}">${took(c) || "&nbsp;"}</div></div>`;
    let ml = ""; for (let i = 0; i < this.sans.length; i += 2) ml += `<div><i>${i / 2 + 1}.</i><span>${this.sans[i]}</span><span>${this.sans[i + 1] || ""}</span></div>`;
    const top = this.flip() ? 1 : -1;
    return `${row(top)}<div class="chmoves">${ml || `<div class="info">Tap a piece, then where it should go.</div>`}</div>${row(-top)}
      ${this.over ? `<div class="info pnote">${esc(this.over)}</div><button class="pill on" data-chess="again">Play again</button>` : ""}`;
  }
  status() {
    if (this.over) return this.card.msg(this.over);
    const p = this.pos, chk = p.inCheck() ? " · Check!" : "";
    this.card.msg(this.thinking ? `The wall is thinking…${chk}` : this.two ? `${p.side > 0 ? "White" : "Black"} to move${chk}` : `Your move${chk}`);
  }
  click(e) {
    const pr = e.target.closest("[data-pr]"); if (pr) { const m = this.promo.find((x) => x.pr === +pr.dataset.pr); this.promo = null; return this.play(m); }
    if (this.promo) { this.promo = null; this.render(); return; }
    if (e.target.closest("[data-chess=again]")) return this.newGame();
    const sq = e.target.closest("[data-sq]"); if (sq) this.tap(+sq.dataset.sq);
  }
  tap(s) {
    if (this.over || this.thinking || this.wallTurn()) return;
    const p = this.pos, ms = this.legal.filter((m) => m.f === this.sel && m.t === s);
    if (this.sel >= 0 && ms.length) { if (ms.length > 1) { this.promo = ms; this.render(); } else this.play(ms[0]); return; }
    this.sel = p.b[s] && (p.b[s] > 0) === (p.side > 0) && s !== this.sel ? s : -1; this.render();
  }
  play(m) {
    const p = this.pos; this.sans.push(CH.san(p, m, this.legal)); this.mv.push([m.f, m.t]);
    p.make(m); p.st.length = 0; this.hist.push(p.state()); this.legal = p.legal(); this.sel = -1;
    this.checkEnd(); this.save(); this.render();
    if (!this.over && this.wallTurn()) this.think();
  }
  checkEnd() {
    const p = this.pos, key = p.key(), win = (c) => (this.two ? `${c > 0 ? "White" : "Black"} wins by checkmate!` : c === this.you ? "🎉 Checkmate, you win!" : "Checkmate: the wall wins");
    if (!this.legal.length) this.over = p.inCheck() ? win(-p.side) : "Stalemate: it's a draw";
    else if (p.half >= 100) this.over = "Draw: 50 moves with no capture or pawn move";
    else if (this.hist.filter((h) => new CH.Pos(h).key() === key).length >= 3) this.over = "Draw: same position three times";
    else { const rest = Array.from(p.b).filter((x) => x && Math.abs(x) !== 6); if (!rest.length || (rest.length === 1 && [2, 3].includes(Math.abs(rest[0])))) this.over = "Draw: not enough pieces left to checkmate"; }
    if (this.over && !this.two && !this.hsDone && !this.legal.length && p.inCheck() && p.side === -this.you) {
      this.hsDone = true; this.save(); const moves = Math.ceil(this.sans.length / 2);
      this._t = setTimeout(() => this.card.highScore("chess-" + this.lvl, moves, `vs ${CH_LEVEL[this.lvl]}`, () => this.draw()), 1500);
    }
  }
  think() {
    const tok = ++this.token, t0 = performance.now(), state = this.pos.state(), lvl = this.lvl; this.thinking = true; this.status();
    const done = (mv) => {
      if (tok !== this.token || this._gone) return;
      const m = mv && this.legal.find((x) => x.f === mv.f && x.t === mv.t && (x.pr || 0) === (mv.pr || 0)); if (!m) { this.thinking = false; return; }
      this._t = setTimeout(() => { if (tok !== this.token) return; this.thinking = false; this.play(m); }, Math.max(0, 600 - (performance.now() - t0)));
    };
    try {
      if (!this.worker) {
        const src = `const E=(${chessCore.toString()})();onmessage=(e)=>{const m=E.search(new E.Pos(e.data.s),e.data.lvl);postMessage({tok:e.data.tok,m:m&&{f:m.f,t:m.t,pr:m.pr||0}})};`;
        this.worker = new Worker(URL.createObjectURL(new Blob([src], { type: "text/javascript" })));
        this.worker.onmessage = (e) => this._onWorker?.(e.data);
      }
      this._onWorker = (d) => d.tok === tok && done(d.m); this.worker.postMessage({ s: state, lvl, tok });
    } catch (err) {   // no worker: think on the page (the screen pauses for a moment)
      this._t = setTimeout(() => { const m = CH.search(new CH.Pos(state), lvl); done(m && { f: m.f, t: m.t, pr: m.pr || 0 }); }, 50);
    }
  }
}

/* ───────── Checkers (American rules): forced jumps, multi-jumps, crowning ends the move ─────────
   checkersCore() is self-contained so it also runs in a Web Worker. Squares 0–63, row 0 at the top; dark squares only.
   1 black man, 2 black king (black starts at the top and moves first), -1 red man, -2 red king. */
function checkersCore() {
  const D = [[1, -1], [1, 1], [-1, -1], [-1, 1]];
  const START = () => { const b = new Array(64).fill(0); for (let s = 0; s < 64; s++) { const r = s >> 3, c = s & 7; if ((r + c) % 2) b[s] = r < 3 ? 1 : r > 4 ? -1 : 0; } return { b, side: 1, quiet: 0 }; };
  class Pos {
    constructor(s) { s = s || START(); this.b = Int8Array.from(s.b); this.side = s.side; this.quiet = s.quiet || 0; this.st = []; }
    state() { return { b: Array.from(this.b), side: this.side, quiet: this.quiet }; }
    key() { return this.b.join("") + this.side; }
    jumps(sq, pc, path, caps, out) {
      const b = this.b, r = sq >> 3, c = sq & 7, king = pc === 2 || pc === -2, s = pc > 0 ? 1 : -1; let found = false;
      for (const [dr, dc] of D) {
        if (!king && dr !== s) continue;
        const r2 = r + 2 * dr, c2 = c + 2 * dc; if (r2 < 0 || r2 > 7 || c2 < 0 || c2 > 7) continue;
        const m = (r + dr) * 8 + c + dc, t = r2 * 8 + c2;
        if (b[m] && (b[m] > 0) !== (s > 0) && !caps.includes(m) && !b[t]) {
          found = true; const np = [...path, t], nc = [...caps, m];
          if (!king && r2 === (s > 0 ? 7 : 0)) out.push({ path: np, caps: nc, crown: true }); else this.jumps(t, pc, np, nc, out);
        }
      }
      if (!found && caps.length) out.push({ path, caps, crown: false });
    }
    gen() {
      const b = this.b, s = this.side, out = [];
      for (let f = 0; f < 64; f++) { const pc = b[f]; if (!pc || (pc > 0) !== (s > 0)) continue; b[f] = 0; this.jumps(f, pc, [f], [], out); b[f] = pc; }
      if (!out.length) for (let f = 0; f < 64; f++) {
        const pc = b[f]; if (!pc || (pc > 0) !== (s > 0)) continue; const r = f >> 3, c = f & 7, king = pc === 2 || pc === -2;
        for (const [dr, dc] of D) {
          if (!king && dr !== s) continue; const r1 = r + dr, c1 = c + dc; if (r1 < 0 || r1 > 7 || c1 < 0 || c1 > 7) continue;
          const t = r1 * 8 + c1; if (!b[t]) out.push({ path: [f, t], caps: [], crown: !king && r1 === (s > 0 ? 7 : 0) });
        }
      }
      for (const m of out) { m.f = m.path[0]; m.t = m.path[m.path.length - 1]; }
      return out;
    }
    make(m) {
      const b = this.b, pc = b[m.f]; m.pc = pc; m.cv = m.caps.map((x) => b[x]); this.st.push(this.quiet);
      b[m.f] = 0; for (const x of m.caps) b[x] = 0; b[m.t] = m.crown ? pc * 2 : pc;
      this.quiet = m.caps.length || pc === 1 || pc === -1 ? 0 : this.quiet + 1; this.side = -this.side;
    }
    unmake(m) {
      const b = this.b; this.side = -this.side; this.quiet = this.st.pop();
      b[m.t] = 0; b[m.f] = m.pc; m.caps.forEach((x, i) => (b[x] = m.cv[i]));
    }
    eval() {
      const b = this.b; let sc = 0;
      for (let s = 0; s < 64; s++) {
        const pc = b[s]; if (!pc) continue; const r = s >> 3, c = s & 7, own = pc > 0 ? 1 : -1;
        let v;
        if (pc === 2 || pc === -2) v = 165 + (7 - Math.abs(c - 3.5) - Math.abs(r - 3.5)) * 2;
        else { const adv = pc > 0 ? r : 7 - r; v = 100 + adv * 4 + (adv === 0 ? 8 : 0) + (c === 0 || c === 7 ? -3 : 0); }
        sc += own * v;
      }
      return sc * this.side;
    }
  }
  const LEVELS = [null, { d: 2, noise: 70 }, { d: 4, noise: 12 }, { d: 14, noise: 0, ms: 1200 }];
  function search(p, level) {
    const cfg = LEVELS[level] || LEVELS[2], WIN = 100000, t0 = performance.now(); let nodes = 0, stop = false;
    const tick = () => { if ((++nodes & 1023) === 0 && cfg.ms && performance.now() - t0 > cfg.ms) stop = true; return stop; };
    function nega(depth, alpha, beta, ply) {
      if (tick()) return 0;
      const ms = p.gen(); if (!ms.length) return -WIN + ply;
      if (depth <= 0 && (!ms[0].caps.length || ply > 40)) return p.eval();   // jumps are forced: keep going through them
      if (ms.length > 1) ms.sort((a, b) => b.caps.length - a.caps.length || b.crown - a.crown);
      let best = -Infinity;
      for (const m of ms) {
        p.make(m); const s = -nega(depth - 1, -beta, -alpha, ply + 1); p.unmake(m); if (stop) return 0;
        if (s > best) best = s; if (s > alpha) alpha = s; if (alpha >= beta) break;
      }
      return best;
    }
    let root = p.gen(); if (!root.length) return null; if (root.length === 1) return root[0];
    let best = root[0], scores = new Map();
    for (let d = 1; d <= cfg.d; d++) {
      const sc = new Map(); let alpha = -Infinity;
      for (const m of root) { p.make(m); const s = -nega(d - 1, -Infinity, cfg.noise ? Infinity : -alpha, 1); p.unmake(m); if (stop) break; sc.set(m, s); if (s > alpha) alpha = s; }
      if (stop && sc.size < root.length) { if (sc.size) { const top = [...sc].sort((a, b) => b[1] - a[1])[0]; if (top[1] > (scores.get(best) ?? -Infinity)) best = top[0]; } break; }
      scores = sc; root = [...root].sort((a, b) => sc.get(b) - sc.get(a)); best = root[0];
      if (sc.get(best) > WIN - 200) break;
    }
    if (cfg.noise) { let top = -Infinity; for (const m of root) { const v = (scores.get(m) ?? -Infinity) + Math.random() * cfg.noise; if (v > top) { top = v; best = m; } } }
    return best;
  }
  return { Pos, START, search };
}
const CK = checkersCore();
const CK_LEVEL = ["", "Easy", "Medium", "Hard"];
class Checkers {
  constructor(card) {
    this.card = card; const s = store.get("checkers", null);
    if (s?.hist?.length) Object.assign(this, s); else { this.lvl = 1; this.two = false; this.you = 1; this.reset(); }
    this.pos = new CK.Pos(this.hist[this.hist.length - 1]); this.legal = this.pos.gen(); this.path = []; this.token = 0;
  }
  reset() { Object.assign(this, { hist: [CK.START()], mv: [], over: null, hsDone: false }); }
  save() { const { lvl, two, you, hist, mv, over, hsDone } = this; store.set("checkers", { lvl, two, you, hist, mv, over, hsDone }); }
  destroy() { this._gone = true; this.token++; clearTimeout(this._t); this.worker?.terminate(); }
  acts() {
    return [1, 2, 3].map((n) => ({ id: "l" + n, label: CK_LEVEL[n], on: !this.two && this.lvl === n }))
      .concat(this.two ? [] : [{ id: "side", label: this.you > 0 ? "You: Black" : "You: Red" }], [{ id: "two", label: "2 players", on: this.two }, { id: "undo", label: "Undo" }, { id: "new", label: "New game" }]);
  }
  boards() { const b = "ck-" + this.lvl; return [b, ...["ck-1", "ck-2", "ck-3"].filter((x) => x !== b)]; }
  act(id) {
    if (id === "undo") return this.undo();
    if (id[0] === "l") { this.two = false; this.lvl = +id[1]; } else if (id === "two") this.two = true; else if (id === "side") this.you = -this.you;
    this.newGame(); this.card.acts();
  }
  newGame() { this.token++; this.reset(); this.pos = new CK.Pos(); this.legal = this.pos.gen(); this.path = []; this.thinking = false; this.save(); this.draw(); }
  wallTurn() { return !this.two && this.pos.side === -this.you; }
  flip() { return !this.two && this.you > 0; }   // black starts at the top: turn the board when you play black
  colour(c) { return c > 0 ? "Black" : "Red"; }
  name(c) { return this.two ? this.colour(c) : c === this.you ? `You · ${this.colour(c)}` : `The wall · ${CK_LEVEL[this.lvl]}`; }
  undo() {
    if (this.hist.length < 2) return;
    this.token++; this.thinking = false;
    const n = !this.two && this.pos.side === this.you ? 2 : 1; if (this.hist.length - n < 1) return;
    this.hist.length -= n; this.mv.length -= n; this.over = null;
    this.pos = new CK.Pos(this.hist[this.hist.length - 1]); this.legal = this.pos.gen(); this.path = []; this.save(); this.render();
    if (this.wallTurn()) this.think();
  }
  draw() { this.card.stage(`<div class="chw"><div class="chb ckb"></div></div><div class="side gside chside"></div>`); this.render(); if (this.wallTurn() && !this.over) this.think(); }
  render() {
    const root = this.card.root, bd = root.querySelector(".ckb"); if (!bd) return;
    const p = this.pos, last = this.mv[this.mv.length - 1] || [], fl = this.flip(), n = this.path.length;
    const next = new Set(), movable = new Set();
    if (n) for (const m of this.legal) if (this.path.every((x, i) => m.path[i] === x)) next.add(m.path[n]);
    if (!this.over && !this.wallTurn() && this.legal[0]?.caps.length) for (const m of this.legal) movable.add(m.f);
    let h = "";
    for (let d = 0; d < 64; d++) {
      const s = fl ? 63 - d : d, r = s >> 3, c = s & 7, pc = p.b[s], dark = (r + c) % 2, cls = ["sq", dark ? "d" : "l"];
      if (last.includes(s)) cls.push("last"); if (this.path.includes(s)) cls.push("sel"); if (next.has(s)) cls.push("tg"); if (movable.has(s) && !n) cls.push("must");
      h += `<div class="${cls.join(" ")}" ${dark ? `data-sq="${s}"` : ""}>${pc ? `<span class="ck ${pc > 0 ? "kb" : "kr"}">${Math.abs(pc) === 2 ? "♔\uFE0E" : ""}</span>` : ""}</div>`;
    }
    bd.innerHTML = h;
    const side = root.querySelector(".chside"); if (side) side.innerHTML = this.sideHtml();
    this.status();
  }
  sideHtml() {
    const cnt = (c) => Array.from(this.pos.b).filter((x) => x && (x > 0) === (c > 0)), top = this.flip() ? -1 : 1;
    const row = (c) => { const ps = cnt(c), k = ps.filter((x) => Math.abs(x) === 2).length; return `<div class="prow ${this.pos.side === c && !this.over ? "on" : ""}"><b>${esc(this.name(c))}</b><small>${ps.length} piece${ps.length === 1 ? "" : "s"}${k ? ` · ${k} king${k > 1 ? "s" : ""}` : ""} · took ${12 - cnt(-c).length}</small></div>`; };
    return `${row(top)}<div class="info">${this.over ? "" : "Tap a piece, then where it goes. For a double jump, tap each landing square in turn. Jumps are a must."}</div>${row(-top)}
      ${this.over ? `<div class="info pnote">${esc(this.over)}</div><button class="pill on" data-ck="again">Play again</button>` : ""}`;
  }
  status() {
    if (this.over) return this.card.msg(this.over);
    const jump = this.legal[0]?.caps.length ? " · you must jump" : "";
    this.card.msg(this.thinking ? "The wall is thinking…" : this.two ? `${this.colour(this.pos.side)} to move${jump}` : `Your move${jump}`);
  }
  click(e) {
    if (e.target.closest("[data-ck=again]")) return this.newGame();
    const sq = e.target.closest("[data-sq]"); if (sq) this.tap(+sq.dataset.sq);
  }
  tap(s) {
    if (this.over || this.thinking || this.wallTurn()) return;
    const n = this.path.length;
    if (n) {
      const nx = this.legal.filter((m) => this.path.every((x, i) => m.path[i] === x) && m.path[n] === s);
      if (nx.length) { this.path = [...this.path, s]; const done = nx.find((m) => m.path.length === n + 1); if (done) return this.play(done); return this.render(); }
      if (n > 1 && s !== this.path[0]) return;   // mid-jump: keep going (tap the first piece again to start over)
    }
    this.path = this.legal.some((m) => m.f === s) && this.path[0] !== s ? [s] : []; this.render();
  }
  play(m) {
    const p = this.pos; p.make(m); p.st.length = 0; this.mv.push(m.path.concat(m.caps)); this.hist.push(p.state());
    this.legal = p.gen(); this.path = []; this.checkEnd(); this.save(); this.render();
    if (!this.over && this.wallTurn()) this.think();
  }
  checkEnd() {
    const p = this.pos;
    if (!this.legal.length) {
      const w = -p.side; this.over = this.two ? `${this.colour(w)} wins!` : w === this.you ? "🎉 You win!" : "The wall wins";
      if (!this.two && w === this.you && !this.hsDone) { this.hsDone = true; const moves = Math.ceil((this.hist.length - 1) / 2); this._t = setTimeout(() => this.card.highScore("ck-" + this.lvl, moves, `vs ${CK_LEVEL[this.lvl]}`, () => this.draw()), 1500); }
    } else if (p.quiet >= 80) this.over = "Draw: 40 moves each with only kings moving and no jumps";
    else { const key = p.key(); if (this.hist.filter((h) => new CK.Pos(h).key() === key).length >= 3) this.over = "Draw: same position three times"; }
  }
  think() {
    const tok = ++this.token, t0 = performance.now(), state = this.pos.state(), lvl = this.lvl; this.thinking = true; this.status();
    const done = (path) => {
      if (tok !== this.token || this._gone) return;
      const m = path && this.legal.find((x) => x.path.join() === path.join()); if (!m) { this.thinking = false; return; }
      this._t = setTimeout(() => { if (tok !== this.token) return; this.thinking = false; this.play(m); }, Math.max(0, 600 - (performance.now() - t0)));
    };
    try {
      if (!this.worker) {
        const src = `const E=(${checkersCore.toString()})();onmessage=(e)=>{const m=E.search(new E.Pos(e.data.s),e.data.lvl);postMessage({tok:e.data.tok,m:m&&m.path})};`;
        this.worker = new Worker(URL.createObjectURL(new Blob([src], { type: "text/javascript" })));
        this.worker.onmessage = (e) => this._onWorker?.(e.data);
      }
      this._onWorker = (d) => d.tok === tok && done(d.m); this.worker.postMessage({ s: state, lvl, tok });
    } catch (err) { this._t = setTimeout(() => { const m = CK.search(new CK.Pos(state), lvl); done(m && m.path); }, 50); }
  }
}

/* ───────── Cribbage: two hands to 121, scored automatically with the breakdown shown ───────── */
const cardFace = (c) => `<div class="sc1 ${red(c) ? "r" : ""}"><b>${RANKS[c.r]}<br>${SUITS[c.s]}</b><i>${SUITS[c.s]}</i><b class="br">${RANKS[c.r]}<br>${SUITS[c.s]}</b></div>`;
const cribVal = (c) => Math.min(c.r, 10);
const cribName = (c) => `${RANKS[c.r]}${SUITS[c.s]}`;
function cribScore(hand, st, crib) {
  const cards = st ? [...hand, st] : [...hand], n = cards.length, items = [];
  let fif = 0; for (let m = 1; m < 1 << n; m++) { let s = 0; for (let i = 0; i < n; i++) if ((m >> i) & 1) s += cribVal(cards[i]); if (s === 15) fif++; }
  if (fif) items.push([fif === 1 ? "Fifteen" : `${fif} fifteens`, fif * 2]);
  const h = new Array(15).fill(0); for (const c of cards) h[c.r]++;
  for (let r = 1; r <= 13; r++) if (h[r] >= 2) items.push([h[r] === 2 ? `Pair of ${RANKS[r]}s` : h[r] === 3 ? `Three ${RANKS[r]}s` : `Four ${RANKS[r]}s`, [0, 0, 2, 6, 12][h[r]]]);
  for (let r = 1; r <= 13;) { if (!h[r]) { r++; continue; } let e = r, mult = 1; while (e <= 13 && h[e]) { mult *= h[e]; e++; } const L = e - r; if (L >= 3) items.push([mult === 1 ? `Run of ${L}` : `${mult} runs of ${L}`, L * mult]); r = e; }
  if (hand.length === 4 && hand.every((c) => c.s === hand[0].s)) { if (st && st.s === hand[0].s) items.push(["Flush of 5", 5]); else if (!crib) items.push(["Flush", 4]); }
  if (st && hand.some((c) => c.r === 11 && c.s === st.s)) items.push(["Nobs (jack of the cut card's suit)", 1]);
  return { total: items.reduce((a, x) => a + x[1], 0), items };
}
function pegPoints(seq, count) {
  const items = [], L = seq.length;
  if (count === 15) items.push(["Fifteen", 2]); if (count === 31) items.push(["Thirty-one", 2]);
  let k = 1; while (k < L && seq[L - 1 - k].r === seq[L - 1].r) k++;
  if (k >= 2) items.push([k === 2 ? "Pair" : k === 3 ? "Three of a kind" : "Four of a kind", [0, 0, 2, 6, 12][k]]);
  for (let n = L; n >= 3; n--) { const rs = seq.slice(L - n).map((c) => c.r).sort((a, b) => a - b); if (rs.every((r, i) => !i || r === rs[i - 1] + 1)) { items.push([`Run of ${n}`, n]); break; } }
  return items;
}
/* Pegboards. "classic" is the straight three-street board. The others follow a centreline traced with turtle steps,
   ["L", length] or ["A", radius, degrees] (+ turns clockwise on screen), fitted into the box, one lane per player.
   Holes sit at the same distance along the centreline in every lane, so they line up across curves like a real board. */
const CRIB_COL = ["#2563eb", "#dc2626", "#16a34a"];
const CRIB_HAIRPIN = [["L", 900], ["A", 90, -180], ["L", 900], ["A", 45, -180], ["L", 760]];
const CRIB_BOARDS = {
  classic: { name: "Classic" },
  hairpin: { name: "Hairpin", path: CRIB_HAIRPIN, H: 300, lw: 15, look: "painted", side: -1 },
  "29": { name: "29", path: [["L", 60], ["A", 70, 130], ["L", 120], ["A", 40, -130], ["L", 700], ["A", 125, -270], ["A", 65, -180], ["L", 40]], H: 330, lw: 13, look: "29", side: 1, fill: 2, card: 3 },
  oval: { name: "Oval · pine", path: [["L", 860], ["A", 110, -180], ["L", 860], ["A", 110, -180]], H: 280, lw: 14, look: "oval", side: -1 },
};
const CRIB_BOARD_KEYS = Object.keys(CRIB_BOARDS);
function cribLayout(key, n) {
  const B = CRIB_BOARDS[key]; if (!B?.path) return null;
  let x = 0, y = 0, hd = 0; const pts = [[0, 0]], arcs = [];
  for (const [t, a, b] of B.path) {
    if (t === "L") { x += a * Math.cos(hd); y += a * Math.sin(hd); pts.push([x, y]); continue; }
    const turn = (b * Math.PI) / 180, sg = Math.sign(turn), cx = x - sg * a * Math.sin(hd), cy = y + sg * a * Math.cos(hd), p0 = Math.atan2(y - cy, x - cx);
    const steps = Math.max(10, Math.ceil((Math.abs(turn) * a) / 4));
    for (let i = 1; i <= steps; i++) { const ph = p0 + (turn * i) / steps; pts.push([cx + a * Math.cos(ph), cy + a * Math.sin(ph)]); }
    [x, y] = pts[pts.length - 1]; hd += turn; arcs.push({ cx, cy, r: a });
  }
  const W = 1290, H = B.H, LW = B.lw, band = n * LW, pad = band / 2 + 26;
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]), x0 = Math.min(...xs), y0 = Math.min(...ys), bw = Math.max(...xs) - x0, bh = Math.max(...ys) - y0;
  const s = Math.min((W - 2 * pad) / bw, (H - 2 * pad) / bh), ox = (W - bw * s) / 2 - x0 * s, oy = (H - bh * s) / 2 - y0 * s;
  const P = pts.map(([px, py]) => [px * s + ox, py * s + oy]), cum = [0];
  for (let i = 1; i < P.length; i++) cum.push(cum[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
  const Lt = cum[cum.length - 1], sp = Lt / (3 + 119 + 23 * 0.6 + 2);
  const at = (S) => {
    S = Math.max(0, Math.min(Lt, S)); let lo = 0, hi = cum.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= S) lo = m; else hi = m; }
    const [ax, ay] = P[lo], [bx, by] = P[hi], L = cum[hi] - cum[lo] || 1, t = (S - cum[lo]) / L, dx = (bx - ax) / L, dy = (by - ay) / L;
    return [ax + (bx - ax) * t, ay + (by - ay) * t, -dy, dx];
  };
  const nAt = (i) => { const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [P[i][0], P[i][1], -(b[1] - a[1]) / L, (b[0] - a[0]) / L]; };
  const S = (k) => (3 + (k - 1) + Math.floor((k - 1) / 5) * 0.6) * sp;
  const off = (p) => (p - (n - 1) / 2) * LW;
  const hole = (p, k) => { if (k >= 121) { const [hx, hy] = at(Lt - sp); return [hx, hy]; } const [hx, hy, nx, ny] = at(k === -1 ? sp : k <= 0 ? 2 * sp : S(k)), d = off(p); return [hx + nx * d, hy + ny * d]; };
  return { B, W, H, n, LW, band, s, ox, oy, P, Lt, sp, at, nAt, S, off, hole, arcs: arcs.map((a) => ({ cx: a.cx * s + ox, cy: a.cy * s + oy, r: a.r * s })) };
}
const CRIB_LOOKS = {
  painted: { wood: ["#efd5a3", "#d8ae70"], edge: "#9a6b34", hole: "#24170c", line: "#3b2412", num: "#3b2412", lanes: ["#c62f35", "#f4f1e8", "#203a6b"] },
  "29": { wood: ["#ebc893", "#cf9f62"], edge: "#8a5a2b", hole: "#3b2412", line: "#fffaf0", num: "#d32f2f" },
  oval: { wood: ["#dda46a", "#b87640"], edge: "#7a4a22", hole: "#2a1a0e", line: "", num: "#5b3a1e", inlay: "#4a3324", etch: "#d8b083" },
};
function cribShapedSvg(L) {
  const { B, n, band, at, S, off, hole, LW } = L, K = CRIB_LOOKS[B.look], f = (v) => v.toFixed(1);
  const poly = (d) => L.P.map((_, i) => { const [x, y, nx, ny] = L.nAt(i); return `${f(x + nx * d)},${f(y + ny * d)}`; }).join(" ");
  let bg = "", lanes = "", marks = "", holes = "", txt = "";
  const mid = poly(0);
  if (B.look === "29" || B.look === "oval") {
    if (B.look === "oval") bg += `<polygon points="${mid}" fill="${K.inlay}"/>`;
    if (B.fill != null) { const a = L.arcs[B.fill]; bg += `<circle cx="${f(a.cx)}" cy="${f(a.cy)}" r="${f(a.r)}" fill="url(#crw2)" stroke="${K.edge}" stroke-width="3"/>`; }
    bg += `<polyline points="${mid}" fill="none" stroke="${K.edge}" stroke-width="${band + 46}" stroke-linejoin="round" stroke-linecap="round"/><polyline points="${mid}" fill="none" stroke="url(#crw2)" stroke-width="${band + 40}" stroke-linejoin="round" stroke-linecap="round"/>`;
    if (B.fill != null) { const a = L.arcs[B.fill]; bg += `<circle cx="${f(a.cx)}" cy="${f(a.cy)}" r="${f(Math.max(0, a.r - band / 2 - 19))}" fill="url(#crw2)"/>`; }
    if (B.card != null) { const a = L.arcs[B.card], w = 46, h = 64; bg += `<g transform="translate(${f(a.cx - 8)},${f(a.cy - 52)}) rotate(-8)"><rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="5" fill="#fff" stroke="#555" stroke-width="1.2"/><text x="${-w / 2 + 5}" y="${-h / 2 + 14}" fill="#d32f2f" style="font:800 13px system-ui">5</text><text x="0" y="8" fill="#d32f2f" text-anchor="middle" style="font:24px 'DejaVu Sans'">♦&#xFE0E;</text></g>`; }
    if (B.look === "oval") {
      const xs = L.P.map((p) => p[0]), ys = L.P.map((p) => p[1]), cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
      bg += `<g fill="${K.etch}" opacity=".85" transform="translate(${f(cx)},${f(cy)})"><polygon points="-260,38 -190,-14 -150,10 -90,-40 -30,14 10,-6 70,-46 140,6 190,-20 260,38"/>`
        + `<rect x="-5" y="20" width="10" height="20"/><polygon points="0,-62 -26,-22 -14,-22 -34,4 -18,4 -40,26 40,26 18,4 34,4 14,-22 26,-22"/>`
        + `<polygon points="-110,40 -100,10 -90,40" /><polygon points="110,40 120,6 130,40"/></g>`;
    }
  } else {
    const xs = L.P.map((p) => p[0]), ys = L.P.map((p) => p[1]), m = band / 2 + 30, x1 = Math.min(...xs) - m, y1 = Math.min(...ys) - m;
    bg += `<rect x="${f(x1)}" y="${f(y1)}" width="${f(Math.max(...xs) + m - x1)}" height="${f(Math.max(...ys) + m - y1)}" rx="22" fill="url(#crw2)" stroke="${K.edge}" stroke-width="3"/>`;
  }
  if (K.lanes) for (let p = 0; p < n; p++) lanes += `<polyline points="${poly(off(p))}" fill="none" stroke="${K.lanes[n === 2 ? [0, 2][p] : p]}" stroke-width="${LW - 1}" stroke-linejoin="round"/>`;
  if (K.line) {
    const edges = K.lanes ? Array.from({ length: n + 1 }, (_, i) => -band / 2 + i * LW) : [-band / 2 - 3, band / 2 + 3];
    for (const d of edges) lanes += `<polyline points="${poly(d)}" fill="none" stroke="${K.line}" stroke-width="1.3" stroke-linejoin="round" opacity=".85"/>`;
    for (let k = 5; k < 120; k += 5) { const [x, y, nx, ny] = at((S(k) + S(k + 1)) / 2), e = band / 2 + 3; marks += `<line x1="${f(x - nx * e)}" y1="${f(y - ny * e)}" x2="${f(x + nx * e)}" y2="${f(y + ny * e)}" stroke="${K.line}" stroke-width="1.3" opacity=".85"/>`; }
  }
  const r = L.sp < 15 ? 2.9 : 3.4;
  for (let p = 0; p < n; p++) for (let k = -1; k <= 120; k++) { const [x, y] = hole(p, k); holes += `<circle cx="${f(x)}" cy="${f(y)}" r="${r}"/>`; }
  const [fx, fy] = hole(0, 121); holes += `<circle cx="${f(fx)}" cy="${f(fy)}" r="6"/>`;
  const side = B.side || 1, put = (Sx, d, t, cls) => { const [x, y, nx, ny] = at(Sx); return `<text x="${f(x + nx * d)}" y="${f(y + ny * d)}" ${cls}>${t}</text>`; };
  if (B.look !== "oval") for (let k = 5; k <= 120; k += 5) txt += put(S(k), side * (band / 2 + 13), k, `class="crn"`);
  txt += put((S(90) + S(91)) / 2, -side * (band / 2 + 13), "S", `class="crn sk"`);
  txt += put(1.5 * L.sp, -side * (band / 2 + 16), "START", `class="crn st"`) + put(L.Lt - L.sp, (B.look === "oval" ? side : -side) * (band / 2 + 16), "FINISH", `class="crn st"`);
  return `<defs><linearGradient id="crw2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${K.wood[0]}"/><stop offset="1" stop-color="${K.wood[1]}"/></linearGradient></defs>
    ${bg}${lanes}${marks}<g fill="${K.hole}">${holes}</g><g fill="${K.num}" style="font:600 11px system-ui;text-anchor:middle;dominant-baseline:middle">${txt}</g>`;
}
class Cribbage {
  constructor(card) {
    this.card = card; const s = store.get("crib", null);
    if (s?.hands) Object.assign(this, s); else { this.two = false; this.n = 2; this.newGame(true); }
    this.n ??= 2; this.bkey = store.get("crib-board", "classic"); if (!CRIB_BOARDS[this.bkey]) this.bkey = "classic";
  }
  static KEYS = ["two", "n", "score", "dealer", "over", "log", "hands", "kept", "deck", "crib", "starter", "phase", "sel", "count", "seq", "old", "said", "lastP", "turn", "shown", "reveal", "discarded", "hsDone", "gain"];
  save() { const o = {}; for (const k of Cribbage.KEYS) o[k] = this[k]; store.set("crib", o); }
  destroy() { this._gone = true; clearTimeout(this._t); clearTimeout(this._hsT); }
  acts() {
    return [{ id: "one", label: "vs Wall", on: !this.two && this.n === 2 }, { id: "three", label: "3 players", on: this.n === 3 }, { id: "two", label: "2 players", on: this.two },
      { id: "board", label: `Board: ${CRIB_BOARDS[this.bkey].name}` }, { id: "new", label: "New game" }];
  }
  boards() { return this.n === 3 ? ["crib3", "crib"] : ["crib", "crib3"]; }
  act(id) {
    if (id === "board") { this.bkey = CRIB_BOARD_KEYS[(CRIB_BOARD_KEYS.indexOf(this.bkey) + 1) % CRIB_BOARD_KEYS.length]; store.set("crib-board", this.bkey); this.card.acts(); return this.draw(); }
    clearTimeout(this._t); if (id !== "new") { this.two = id === "two"; this.n = id === "three" ? 3 : 2; }
    this.newGame(); this.card.acts();
  }
  newGame(quiet) { const n = this.n; Object.assign(this, { score: Array(n).fill(0), gain: Array(n).fill(0), dealer: Math.floor(Math.random() * n), over: null, log: [], hsDone: false }); this.deal(); if (!quiet) this.draw(); }
  nx(p) { return (p + 1) % this.n; }
  name(p) { return this.two ? `Player ${p + 1}` : this.n === 3 ? ["You", "Wall 1", "Wall 2"][p] : p ? "The wall" : "You"; }
  whose(p) { return this.two ? `Player ${p + 1}'s` : p === 0 ? "yours" : this.n === 3 ? `${this.name(p)}'s` : "the wall's"; }
  your(p) { const w = this.whose(p); return w === "yours" ? "your" : w; }
  wall(p) { return !this.two && p > 0; }
  disc() { return this.n === 3 ? 1 : 2; }
  deal() {
    const n = this.n, d = shuffle(Array.from({ length: 52 }, (_, i) => ({ r: (i % 13) + 1, s: Math.floor(i / 13) }))), by = (a, b) => a.r - b.r || a.s - b.s, k = n === 3 ? 5 : 6;
    const hands = Array.from({ length: n }, (_, p) => d.slice(p * k, p * k + k).sort(by)), rest = d.slice(n * k);
    Object.assign(this, { hands, deck: rest, kept: hands.map(() => []), crib: n === 3 ? [rest.shift()] : [], starter: null, phase: "discard", sel: [], count: 0, seq: [], old: [], said: Array(n).fill(false), lastP: null, turn: this.nx(this.dealer), shown: -1, reveal: null, discarded: Array(n).fill(false) });
    this.note(`${this.name(this.dealer)} ${this.dealer || this.two ? "deals" : "deal"}; the crib is ${this.whose(this.dealer)}.${n === 3 ? " One card went straight to the crib." : ""}`);
    for (let p = 1; p < n; p++) if (this.wall(p)) this.discard(p, this.wallDiscard(this.hands[p], this.dealer === p));
    this.save();
  }
  note(t) { this.log.unshift(t); this.log.length = Math.min(this.log.length, 40); }
  peg(p, n, label) {
    if (this.over || !n) return; this.score[p] = Math.min(121, this.score[p] + n); this.gain[p] = n; this.note(`${this.name(p)}: ${label} · ${n}`);
    if (this.score[p] < 121) return;
    const others = this.score.map((v, q) => [q, v]).filter(([q]) => q !== p), best = Math.max(...others.map((o) => o[1]));
    if (this.n === 2) {
      const lose = best, skunk = lose < 91 ? (lose < 61 ? " Double skunk!" : " Skunk!") : "";
      this.over = (this.two ? `🎉 Player ${p + 1} wins, 121 to ${lose}.` : p ? `The wall wins, 121 to ${lose}.` : `🎉 You win, 121 to ${lose}!`) + skunk;
    } else this.over = `${p ? `${this.name(p)} wins` : "🎉 You win"}! ${others.map(([q, v]) => `${this.name(q)} ${v}`).join(", ")}.`;
    if (!this.two && !p && !this.hsDone) { this.hsDone = true; this._hs = [this.n === 3 ? "crib3" : "crib", 121 - best]; }
  }
  // ── the wall's choices ──
  wallDiscard(h, own) {
    const seen = new Set(h.map(cribName)), rest = []; for (let i = 0; i < 52; i++) { const c = { r: (i % 13) + 1, s: Math.floor(i / 13) }; if (!seen.has(cribName(c))) rest.push(c); }
    const k = h.length - 4, combos = []; for (let i = 0; i < h.length; i++) { if (k === 1) combos.push([i]); else for (let j = i + 1; j < h.length; j++) combos.push([i, j]); }
    let best = null;
    for (const idx of combos) {
      const keep = h.filter((_, q) => !idx.includes(q)), disc = idx.map((q) => h[q]);
      let ev = 0; for (const st of rest) ev += cribScore(keep, st, false).total; ev /= rest.length;
      const cv = cribScore(disc, null, true).total + disc.filter((c) => c.r === 5).length * 1.5 + (disc.length === 2 && Math.abs(disc[0].r - disc[1].r) === 1 ? 0.6 : 0);
      ev += own ? cv : -cv; if (!best || ev > best.ev) best = { ev, idx };
    }
    return best.idx;
  }
  wallPeg(p) {
    const h = this.hands[p]; let best = -1, top = -Infinity;
    h.forEach((c, i) => {
      const n = this.count + cribVal(c); if (n > 31) return;
      const pts = pegPoints([...this.seq, c], n).reduce((a, x) => a + x[1], 0); let v = pts * 3 + cribVal(c) * 0.04;
      if (n === 5 || n === 21) v -= 2; else if (n < 15 && n > 4) v -= 0.6;
      if (!this.seq.length) { if (cribVal(c) <= 4) v += 1; if (c.r === 5) v -= 2; }
      if (this.seq.length && this.seq[this.seq.length - 1].r === c.r) v -= 0.4;
      if (v > top) { top = v; best = i; }
    });
    return best;
  }
  // ── flow ──
  canPlay(p) { return this.hands[p].some((c) => this.count + cribVal(c) <= 31); }
  order() { return Array.from({ length: this.n }, (_, k) => (this.dealer + 1 + k) % this.n); }   // left of the dealer first, dealer last
  actor() { return this.phase === "discard" ? this.order().find((p) => !this.discarded[p]) : this.phase === "play" ? this.turn : null; }
  discard(p, idx) {
    const disc = idx.map((i) => this.hands[p][i]); this.crib.push(...disc); this.kept[p] = this.hands[p].filter((_, i) => !idx.includes(i)); this.hands[p] = this.kept[p].slice();
    this.discarded[p] = true; this.sel = []; this.reveal = null;
    if (this.discarded.every(Boolean)) this.cut();
  }
  cut() {
    this.starter = this.deck[Math.floor(Math.random() * this.deck.length)]; this.phase = "play"; this.turn = this.nx(this.dealer);
    this.note(`Cut: ${cribName(this.starter)}`); if (this.starter.r === 11) this.peg(this.dealer, 2, "His heels (a jack turned up)");
  }
  resetCount() { this.old = this.seq; this.count = 0; this.seq = []; this.said = Array(this.n).fill(false); }
  step() {
    clearTimeout(this._t); if (this.over || this.phase !== "play") return this.render();
    if (this.hands.every((h) => !h.length)) {
      if (this.count > 0 && this.count < 31) this.peg(this.lastP, 1, `Last card (${this.count})`);
      if (!this.over) { this.phase = "show"; this.shown = -1; this.reveal = null; this.nextShow(); }
      this.save(); return this.render();
    }
    const p = this.turn;
    if (this.canPlay(p)) {
      if (this.wall(p)) { this.busy = true; this.render(); this._t = setTimeout(() => { this.busy = false; this.playCard(p, this.wallPeg(p)); }, 1000); }
      else { this.save(); this.render(); }
      return;
    }
    if (this.hands.some((_, q) => q !== p && this.canPlay(q))) {
      if (this.hands[p].length && !this.said[p]) { this.said[p] = true; this.note(`${this.name(p)}: Go (nothing fits on ${this.count})`); }
      this.turn = this.nx(p); return this.step();
    }
    if (this.count > 0 && this.count < 31) this.peg(this.lastP, 1, `Go: nobody can play on ${this.count}`);
    this.resetCount(); this.turn = this.nx(this.lastP); this.step();
  }
  playCard(p, i) {
    if (this._gone || i < 0) return;
    const c = this.hands[p].splice(i, 1)[0]; this.count += cribVal(c); this.seq.push(c); this.old = []; this.lastP = p;
    this.note(`${this.name(p)} ${this.two || p ? "plays" : "play"} ${cribName(c)} · count ${this.count}`);
    for (const [l, n] of pegPoints(this.seq, this.count)) this.peg(p, n, l);
    if (this.over) { this.save(); return this.render(); }
    if (this.count === 31) this.resetCount();
    this.turn = this.nx(p); this.reveal = this.two ? this.reveal : null; this.step();
  }
  showList() { return [...this.order().map((p) => [p, this.kept[p], false]), [this.dealer, this.crib, true]]; }
  nextShow() {
    this.shown++; if (this.shown > this.n) { this.dealer = this.nx(this.dealer); this.deal(); return; }
    const [p, h, crib] = this.showList()[this.shown], sc = cribScore(h, this.starter, crib);
    this.peg(p, sc.total, `${crib ? "crib" : "hand"} ${sc.total}`);
  }
  // ── drawing ──
  draw() {
    this.lay = cribLayout(this.bkey, this.n);
    this.card.stage(`<div class="crcol"><div class="crw"></div>${this.boardSvg()}</div><div class="side gside crside"></div>`);
    if (this.phase === "play" && !this.over) this.step(); else this.render();
  }
  hole(p, k) {
    if (this.lay) return this.lay.hole(p, k);
    const X0 = 104, G = this.n === 2 ? 58 : 80, row = (st) => 34 + st * G + p * 20;
    if (k === -1) return [X0 - 66, row(0)]; if (k <= 0) return [X0 - 44, row(0)];
    if (k >= 121) return [1256, 34 + G + ((this.n - 1) * 20) / 2];
    const st = Math.floor((k - 1) / 40), i = (k - 1) % 40, c = st === 1 ? 39 - i : i;
    return [X0 + c * 26 + Math.floor(c / 5) * 14, row(st)];
  }
  boardSvg() {
    const n = this.n, pegs = Array.from({ length: n }, (_, p) => ["b", "f"].map((k) => `<g class="crpeg ${k}" data-peg="${p}${k}"><circle r="9.5" fill="${CRIB_COL[p]}" stroke="#fff" stroke-width="2.5"/></g>`).join("")).join("");
    if (this.lay) return `<svg class="crboard" viewBox="0 0 ${this.lay.W} ${this.lay.H}">${cribShapedSvg(this.lay)}${pegs}</svg>`;
    const H = n === 2 ? 200 : 268, G = n === 2 ? 58 : 80, rowY = (st, p) => 34 + st * G + p * 20;
    let h = ""; for (let p = 0; p < n; p++) for (let k = -1; k <= 120; k++) { const [x, y] = this.hole(p, k); h += `<circle cx="${x}" cy="${y}" r="3.8"/>`; }
    let lab = ""; for (let st = 0; st < 3; st++) for (let c = 4; c < 40; c += 5) { const k = st * 40 + (st === 1 ? 40 - c : c + 1), [x, y] = this.hole(n - 1, k); lab += `<text x="${x}" y="${y + 17}">${k}</text>`; }
    const [a] = this.hole(0, 90), [b] = this.hole(0, 91), sx = (a + b) / 2, [gx, gy] = this.hole(0, 121), y1 = rowY(2, 0) - 10, y2 = rowY(2, n - 1) + 6;
    return `<svg class="crboard" viewBox="0 0 1290 ${H}"><defs><linearGradient id="crwood" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b07c45"/><stop offset="1" stop-color="#83562a"/></linearGradient></defs>
      <rect x="2" y="2" width="1286" height="${H - 4}" rx="28" fill="url(#crwood)" stroke="#5b3a1e" stroke-width="3"/>
      <line x1="${sx}" y1="${y1}" x2="${sx}" y2="${y2}" stroke="#fde68a" stroke-width="2" stroke-dasharray="4 3"/><text class="crsk" x="${sx + 5}" y="${y1 - 4}" style="text-anchor:start">skunk</text>
      <g fill="#3b2412">${h}<circle cx="${gx}" cy="${gy}" r="7"/></g><text class="crsk" x="${gx}" y="${gy - 14}">121</text><g class="crlab">${lab}</g>${pegs}</svg>`;
  }
  pegs() {
    const svg = this.card.root.querySelector(".crboard"); if (!svg) return; const fresh = !svg.dataset.set;
    if (fresh) svg.classList.add("still");   // a new board: put the pegs straight in their holes, slide only later moves
    for (let p = 0; p < this.n; p++) {
      const f = this.score[p], b = f - (this.gain?.[p] || 0);
      for (const [k, n] of [["f", f], ["b", b > 0 ? b : -1]]) { const [x, y] = this.hole(p, n), g = svg.querySelector(`[data-peg="${p}${k}"]`); if (g) g.style.transform = `translate(${x}px,${y}px)`; }
    }
    if (fresh) { svg.getBoundingClientRect(); svg.dataset.set = 1; requestAnimationFrame(() => svg.classList.remove("still")); }
  }
  cardEl(c, attrs = "", cls = "") { return `<div class="scd up crc ${cls}" ${attrs}>${cardFace(c)}</div>`; }
  backs(n, cls = "sm") { return Array.from({ length: n }, () => `<div class="scd dn crc ${cls}"></div>`).join(""); }
  render() {
    const root = this.card.root, w = root.querySelector(".crw"); if (!w) return;
    const a = this.actor(), me = this.two ? (a ?? 0) : 0, hidden = this.two && a != null && this.reveal !== a && !this.over, H = this.hands[me];
    let mid;
    if (this.phase === "show") {
      const [p, h, crib] = this.showList()[Math.max(0, Math.min(this.n, this.shown))], sc = cribScore(h, this.starter, crib);
      mid = `<div class="crshow"><div class="crlbl">${esc(this.name(p))}: ${crib ? "crib" : "hand"}</div><div class="crrow">${h.map((c) => this.cardEl(c)).join("")}<div class="crgap"></div>${this.cardEl(this.starter, "", "st")}</div>
        <div class="crsc">${sc.items.map(([l, n]) => `<div><span>${esc(l)}</span><b>${n}</b></div>`).join("") || `<div><span>Nineteen (nothing)</span><b>0</b></div>`}<div class="tot"><span>Total</span><b>${sc.total}</b></div></div></div>`;
    } else {
      const pile = this.seq.length ? this.seq : this.old;
      mid = `<div class="crmid"><div class="crdeck"><div class="crlbl">Cut</div>${this.starter ? this.cardEl(this.starter, "", "st") : `<div class="scd dn crc"></div>`}</div>
        <div class="crpile"><div class="crlbl">${this.phase === "play" ? "The play" : "&nbsp;"}</div><div class="crrow pile ${this.seq.length ? "" : "old"}">${pile.map((c) => this.cardEl(c)).join("")}</div><div class="crcount">${this.phase === "play" ? this.count : ""}</div></div>
        <div class="crdeck"><div class="crlbl">Crib · ${esc(this.whose(this.dealer))}</div>${this.crib.length ? `<div class="scd dn crc"></div><small>${this.crib.length} card${this.crib.length === 1 ? "" : "s"}</small>` : `<div class="crslot"></div>`}</div></div>`;
    }
    const playable = (c) => this.phase === "play" && this.turn === me && !this.busy && this.count + cribVal(c) <= 31;
    const handHtml = hidden ? `${this.backs(H.length, "")}<button class="pill on crreveal" data-cr="reveal">${esc(this.name(a))}: show my cards</button>`
      : H.map((c, i) => this.cardEl(c, `data-ci="${i}"`, (this.sel.includes(i) ? "pick " : "") + (this.phase === "play" && !playable(c) ? "dim" : ""))).join("");
    const opp = this.hands.map((_, q) => q).filter((q) => q !== me).map((q) => `<div><div class="crlbl"><i class="crdot p${q}"></i>${esc(this.name(q))}${this.dealer === q ? " · dealer" : ""}${this.phase === "play" && this.turn === q ? " · to play" : ""}</div><div class="crrow">${this.backs(this.hands[q].length)}</div></div>`).join("");
    w.innerHTML = `<div class="crtop">${opp}</div>${mid}
      ${this.phase === "show" ? "" : `<div class="crhand"><div class="crlbl">${esc(this.two ? this.name(me) : "Your cards")}${this.dealer === me ? " · dealer" : ""}</div><div class="crrow">${handHtml}</div></div>`}`;
    const side = root.querySelector(".crside"); if (side) side.innerHTML = this.sideHtml(hidden);
    this.status(me, hidden); this.pegs();
    if (this._hs) { const [bd, m] = this._hs; this._hs = null; this._hsT = setTimeout(() => this.card.highScore(bd, m, "points ahead", () => this.draw()), 1800); }
  }
  sideHtml(hidden) {
    const track = (p) => `<div class="prow ${this.actor() === p ? "on" : ""}"><b><i class="crdot p${p}"></i>${esc(this.name(p))}<span class="crpts">${this.score[p]}</span></b>
      <small>${this.gain[p] ? `last peg +${this.gain[p]} · ` : ""}${121 - this.score[p]} to go</small></div>`;
    const k = this.disc(); let btn = "";
    if (this.over) btn = `<button class="pill on" data-cr="again">Play again</button>`;
    else if (this.phase === "discard" && !hidden) btn = `<button class="pill ${this.sel.length === k ? "on" : ""}" data-cr="crib" ${this.sel.length === k ? "" : "disabled"}>Put ${k} in ${esc(this.your(this.dealer))} crib</button>`;
    else if (this.phase === "show") btn = `<button class="pill on" data-cr="next">${this.shown < this.n ? "Next count" : "Next hand"}</button>`;
    return `${this.hands.map((_, p) => track(p)).join("")}${btn}<div class="crlog">${this.log.slice(0, 16).map((l) => `<div>${esc(l)}</div>`).join("")}</div>`;
  }
  status(me, hidden) {
    if (this.over) return this.card.msg(this.over);
    if (hidden) return this.card.msg(`Pass to ${this.name(this.actor())}`);
    const you = this.two ? this.name(me) : "You", k = this.disc();
    if (this.phase === "discard") return this.card.msg(`${you}: choose ${k} card${k > 1 ? "s" : ""} for ${this.your(this.dealer)} crib`);
    if (this.phase === "play") return this.card.msg(this.wall(this.turn) ? `${this.name(this.turn)} is playing… count ${this.count}` : `${you}: play a card · count ${this.count}`);
    if (this.phase === "show") { const [p, , crib] = this.showList()[this.shown]; return this.card.msg(`Counting ${p === 0 && !this.two ? "your" : this.name(p) + "'s"} ${crib ? "crib" : "hand"}`.replace("The wall's", "the wall's")); }
  }
  click(e) {
    const b = e.target.closest("[data-cr]"), act = b?.dataset.cr;
    if (act === "again") return this.newGame();
    if (this.over) return;
    if (act === "reveal") { this.reveal = this.actor(); return this.render(); }
    if (act === "next") { this.nextShow(); this.save(); return this.draw(); }
    const a = this.actor(), me = this.two ? a : 0, k = this.disc();
    if (act === "crib" && this.sel.length === k) { this.discard(me, this.sel); this.save(); return this.phase === "play" ? this.step() : this.render(); }
    const ce = e.target.closest("[data-ci]"); if (!ce || (this.two && this.reveal !== a)) return; const i = +ce.dataset.ci;
    if (this.phase === "discard" && a === me) { this.sel = this.sel.includes(i) ? this.sel.filter((x) => x !== i) : this.sel.length < k ? [...this.sel, i] : [...this.sel.slice(1), i]; return this.render(); }
    if (this.phase === "play" && this.turn === me && !this.busy && this.count + cribVal(this.hands[me][i]) <= 31) this.playCard(me, i);
  }
}

const MAKERS = { checkers: Checkers, crib: Cribbage, chess: Chess, pool: Pool, golf: MiniGolf, hang: Hangman, sol: Solitaire, poople: Poople, wordle: Wordle, sudoku: Sudoku, ttt: TicTacToe, cross: Crossword, search: WordFinder, rare: RareFinds, mm: Mastermind, bs: Battleship, globle: Globle };

class WallGames extends HTMLElement {
  setConfig(c) { this._c = c || {}; }
  set hass(h) { this._h = h; }
  getCardSize() { return 12; }
  getGridOptions() { return { columns: "full", rows: "auto" }; }
  connectedCallback() {
    if (!this.shadowRoot) {
      this.attachShadow({ mode: "open" }).innerHTML = `<style>${CSS}</style><div class="wrap"><div class="top"><button class="back" aria-label="All games" hidden><ha-icon icon="mdi:arrow-left"></ha-icon></button><h1>Games</h1><span class="msg"></span><div class="acts"></div></div><div class="stage"></div></div>`;
      const r = this.shadowRoot;
      this.root = r;
      r.querySelector(".back").onclick = () => this._menu();
      r.querySelector(".acts").addEventListener("click", (e) => { const b = e.target.closest("[data-act]"); if (!b || !this._g) return; if (b.dataset.act === "scores") return this.showScores(this._g.boards(), -1, () => this._g.draw()); this._g.act(b.dataset.act); });
      r.querySelector(".stage").addEventListener("click", (e) => {
        if (this._ov) return this._ov.click(e);
        if (this._g) return this._g.click(e);
        const t = e.target.closest("[data-game]"); if (t) this._open(t.dataset.game);
      });
    }
    this._fit(); this._winH = () => this._fit(); window.addEventListener("resize", this._winH);
    this._keyH = (e) => { const tgt = this._ov || this._g; if (!tgt?.key || !this.isConnected || e.composedPath().some((n) => /^(INPUT|TEXTAREA)$/.test(n.tagName || "")) || e.ctrlKey || e.metaKey || e.altKey) return; const k = e.key === "Backspace" ? "BACK" : e.key === "Enter" ? "ENTER" : e.key.length === 1 ? e.key.toUpperCase() : ""; if (k) { e.preventDefault(); tgt.key(k); } };
    window.addEventListener("keydown", this._keyH);
    const last = store.get("open", "");
    if (MAKERS[last]) this._open(last); else this._menu();
  }
  disconnectedCallback() { this._closeOv(true); this._g?.destroy?.(); window.removeEventListener("resize", this._winH); window.removeEventListener("keydown", this._keyH); }
  _fit() { const w = this.shadowRoot?.querySelector(".wrap"); if (w) w.style.height = `${Math.max(400, window.innerHeight - Math.max(0, this.getBoundingClientRect().top))}px`; }
  stage(html) { this.root.querySelector(".stage").innerHTML = html; }
  async judge(Q, said) {   // AI judge for answers not on the list: script.wall_games_judge (HA package wall_games.yaml → Spark)
    if (!this._h?.states?.["script.wall_games_judge"]) return null;
    const ex = Q.tiers.slice(0, 4).map((t) => t.slice(0, 5).map((a) => a[0]).join(", "));
    const call = this._h.connection.sendMessagePromise({ type: "call_service", domain: "script", service: "wall_games_judge",
      service_data: { category: Q.q, answer: said, common: ex[0], good: ex[1], rare: ex[2], deep: ex[3] }, return_response: true });
    try {
      const r = await Promise.race([call, new Promise((_, no) => setTimeout(() => no(new Error("timeout")), 5000))]);
      const v = String(r?.response?.verdict || "").toUpperCase();
      return { COMMON: 0, GOOD: 1, RARE: 2, DEEP: 3, CLEVER: 5 }[v] ?? null;
    } catch (err) { console.warn("wall-games: judge unavailable", err); return null; }
  }
  async listen(done) {   // one voice turn on the wall's Echo Dot (TECHO5); Home Assistant turns the speech into text
    if (this._listening) return;
    const sat = this._c?.satellite || Object.keys(this._h?.states || {}).find((e) => e.startsWith("assist_satellite.") && e.includes("family_wall")) || Object.keys(this._h?.states || {}).find((e) => e.startsWith("assist_satellite."));
    if (!sat) { this.msg("No voice assistant found"); return; }
    this._listening = true; window.wallVoiceQuiet = Date.now() + 25000;
    this.root.querySelectorAll(".mic").forEach((b) => b.classList.add("on")); this.msg("Listening on the Echo Dot… say your answer");
    try {
      const r = await this._h.connection.sendMessagePromise({ type: "call_service", domain: "assist_satellite", service: "ask_question",
        service_data: { entity_id: sat, question: "Go ahead.", preannounce: false }, return_response: true });   // a domain service: entity_id goes in the data
      const res = r?.response?.[sat] || r?.response || {}, text = String(res.sentence || "").replace(/\s+/g, " ").replace(/[.!?]+$/g, "").trim();   // "  Octopus.\n" -> "Octopus"
      if (!text) this.msg("Didn't catch that. Tap the microphone and try again."); else done(text);
    } catch (err) {   // no speech at all comes back as an error ("no_answer")
      console.warn("wall-games: voice answer failed", err);
      this.msg(/answer/i.test(`${err.message} ${err.translation_key || ""}`) ? "Didn't catch that. Tap the microphone and try again." : `The Echo Dot couldn't listen: ${err.message || err.code || err}`);
    }
    finally {
      this._listening = false; window.wallVoiceQuiet = Date.now() + 6000;   // the bubble would pop up with the same words
      this.root.querySelectorAll(".mic").forEach((b) => b.classList.remove("on"));
    }
  }
  msg(t) { this.root.querySelector(".msg").textContent = t || ""; }
  // A finished game calls highScore(); if the score makes the top 10 it asks for a name (blank = "Guest"), saves it with
  // today's date and shows the table, then done() goes back to the game. Returns false when the score doesn't qualify.
  highScore(board, score, detail, done) {
    if (!hs.qualifies(board, score)) return false;
    const ov = { name: "", board, score, detail, done, pending: true };
    const row = (k) => `<div class="kr">${[...k].map((c) => c === "<" ? `<button class="k w" data-k="BACK">⌫</button>` : `<button class="k" data-k="${c}">${c}</button>`).join("")}</div>`;
    ov.draw = () => {
      const recent = store.get("hs-names", []);
      this.stage(`<div class="col hsname"><div class="big">🏆 New high score: ${score} ${BOARDS[board].unit}</div>
        <div class="info">Type your name, or skip to save it as Guest.</div>
        <div class="rin">${esc(ov.name) || "<em>your name</em>"}</div>
        ${recent.length ? `<div class="kr">${recent.map((n) => `<button class="pill" data-name="${esc(n)}">${esc(n)}</button>`).join("")}</div>` : ""}
        <div class="kb">${row("QWERTYUIOP")}${row("ASDFGHJKL")}${row("ZXCVBNM<")}<div class="kr"><button class="k sp" data-k=" ">space</button></div></div>
        <div class="kr"><button class="pill" data-skip="1">Skip (Guest)</button><button class="pill on" data-save="1">Save</button></div></div>`);
      this.msg(`${BOARDS[board].title} · top 10`);
    };
    ov.key = (k) => {
      if (k === "ENTER") return this._saveScore(ov, ov.name);
      if (k === "BACK") ov.name = ov.name.slice(0, -1);
      else if (/^[A-Z ]$/.test(k) && ov.name.length < 12 && !(k === " " && !ov.name)) ov.name += ov.name && ov.name.at(-1) !== " " ? k.toLowerCase() : k;
      else return;
      const el = this.root.querySelector(".rin"); if (el) el.innerHTML = esc(ov.name) || "<em>your name</em>";
    };
    ov.click = (e) => {
      const n = e.target.closest("[data-name]"); if (n) return this._saveScore(ov, n.dataset.name);
      if (e.target.closest("[data-skip]")) return this._saveScore(ov, "");
      if (e.target.closest("[data-save]")) return this._saveScore(ov, ov.name);
      const k = e.target.closest("[data-k]"); if (k) ov.key(k.dataset.k);
    };
    this._ov = ov; this.root.querySelector(".acts").innerHTML = ""; ov.draw();
    return true;
  }
  _saveScore(ov, name) {
    name = name.trim() || "Guest";
    const at = hs.add(ov.board, { name, score: ov.score, date: hs.date(), detail: ov.detail || "", t: Date.now() });
    if (name !== "Guest") store.set("hs-names", [name, ...store.get("hs-names", []).filter((n) => n !== name)].slice(0, 6));
    ov.pending = false;
    this.showScores([ov.board], at, ov.done);
  }
  showScores(boards, hi = -1, done) {   // the high-score page: one table per board, the new entry highlighted
    const fmt = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
    const ov = { click: (e) => { if (e.target.closest("[data-hsdone]")) this._closeOv(); }, key: (k) => { if (k === "ENTER") this._closeOv(); }, done };
    this._ov = ov; this.root.querySelector(".acts").innerHTML = "";
    this.stage(`<div class="col"><div class="hsgrid">${boards.map((b, bi) => { const L = hs.list(b); return `<div class="hs"><h3>🏆 ${BOARDS[b].title}</h3>
      ${L.length ? `<table>${L.map((e, i) => `<tr class="${bi === 0 && i === hi ? "me" : ""}"><td>${i + 1}</td><td>${esc(e.name)}</td><td class="n">${e.score} ${BOARDS[b].unit}</td><td>${fmt(e.date)}</td><td class="d">${esc(e.detail)}</td></tr>`).join("")}</table>`
        : `<div class="info">No scores yet.</div>`}</div>`; }).join("")}</div>
      <button class="pill on" data-hsdone="1">${hi >= 0 ? "Continue" : "Back to the game"}</button></div>`);
    this.msg("High scores");
  }
  _closeOv(leaving) {   // leaving the page with a name still unentered keeps the score as Guest
    const ov = this._ov; if (!ov) return;
    if (ov.pending) { ov.pending = false; hs.add(ov.board, { name: "Guest", score: ov.score, date: hs.date(), detail: ov.detail || "", t: Date.now() }); }
    this._ov = null;
    if (!leaving) { this.acts(); ov.done?.(); }
  }
  acts() { this.root.querySelector(".acts").innerHTML = [...(this._g?.acts() || []), ...(this._g?.boards ? [{ id: "scores", label: "🏆 High scores" }] : [])].map((a) => `<button class="pill ${a.on ? "on" : ""}" data-act="${a.id}">${esc(a.label)}</button>`).join(""); }
  _menu() {
    this._closeOv(true); this._g?.destroy?.();
    this._g = null; store.set("open", "");
    this.root.querySelector(".back").hidden = true; this.root.querySelector("h1").textContent = "Games"; this.msg(""); this.acts();
    this.stage(`<div class="menu">${GAMES.map((g) => `<button class="tile" data-game="${g.id}"><span class="ic" style="background:${g.color}"><ha-icon icon="${g.icon}"></ha-icon></span><b>${g.name}</b><small>${g.blurb}</small></button>`).join("")}</div>`);
  }
  _open(id) {
    const g = GAMES.find((x) => x.id === id); if (!g) return;
    this._closeOv(true); this._g?.destroy?.(); store.set("open", id);
    this.root.querySelector(".back").hidden = false; this.root.querySelector("h1").textContent = g.name;
    try { this._g = new MAKERS[id](this); } catch (err) { console.warn("wall-games: starting fresh", err); store.set(id, null); this._g = new MAKERS[id](this); }
    this.acts(); this._g.draw();
  }
}
if (!customElements.get("wall-games-card")) customElements.define("wall-games-card", WallGames);
window.customCards = window.customCards || [];
window.customCards.push({ type: "wall-games-card", name: "Wall games", description: "Simple touch games for the family wall" });
})();
