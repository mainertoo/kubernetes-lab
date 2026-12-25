/* wall-games — the family wall's Games page (custom:wall-games-card).
 * A menu of simple touch games: Wordle (daily, practice or 2 players), Sudoku, Tic-tac-toe, Crossword, Word finder and Rare Finds.
 * Rare Finds is our own take on rarity trivia like Krillion, with its own questions.
 * Everything runs in the page: puzzles are generated here (Sudoku with one solution, crosswords
 * laid out from the clue list below), games in progress are kept in this browser's localStorage.
 * Letter games bring their own on-screen keys, so the wall's system keyboard never opens.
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
const dayNo = () => Math.floor(new Date().setHours(12, 0, 0, 0) / 864e5);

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
];

const CSS = `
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
.menu{display:grid;grid-template-columns:repeat(3,minmax(300px,380px));gap:22px;align-content:start;padding-top:20px}
.tile{display:flex;flex-direction:column;gap:12px;padding:26px;border-radius:var(--wt-radius, 22px);background:var(--wt-card, var(--ha-card-background, #fff));box-shadow:var(--wt-shadow, 0 2px 10px rgba(0,0,0,.08));min-height:200px}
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
.rall{display:grid;grid-template-columns:repeat(4,1fr);gap:16px;width:100%;max-height:520px;overflow-y:auto}
.rall h3{margin:0 0 8px;font-size:17px;text-transform:uppercase;letter-spacing:1px;opacity:.6}
.rall span{display:inline-block;margin:0 6px 6px 0;padding:6px 10px;border-radius:10px;background:var(--wt-column, #eef0f3);font-size:16px}
.rall span.me{background:#22c55e;color:#fff;font-weight:700}
.rsum{display:flex;flex-direction:column;gap:8px;width:820px}.rsum div{display:flex;justify-content:space-between;gap:20px;font-size:20px;padding:10px 16px;border-radius:12px;background:var(--wt-card, #fff)}
.side{display:flex;flex-direction:column;gap:18px;width:440px}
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
    if (id === "two") Object.assign(this, { two: true, setting: true, answer: "", rows: [], cur: "", done: false, practice: true });   // player 1 picks the word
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
      this.card.stage(`<div class="col"><div class="big">Player 1: type a secret word</div><div class="info">Player 2, look away! The letters stay hidden.</div>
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
    this.card.stage(`<div class="col"><div class="wb">${board}</div><div class="kb">${row("QWERTYUIOP")}${row("ASDFGHJKL")}${row(">ZXCVBNM<")}</div></div>`);
    const st = store.get("wordle-stats", { played: 0, won: 0, streak: 0 });
    if (this.two) this.card.msg(this.done ? (this.rows.at(-1) === this.answer ? `🎉 Player 2 got it in ${this.rows.length}!` : `Player 1 wins! The word was ${this.answer}`) : "2 players · Player 2, guess the word");
    else this.card.msg(this.done ? (this.rows.at(-1) === this.answer ? `🎉 Got it in ${this.rows.length}!` : `The word was ${this.answer}`) + (this.practice ? "" : ` · won ${st.won} of ${st.played}, streak ${st.streak}`) : this.practice ? "Practice word" : "Today's word");
  }
  key(k) {
    if (this.setting) {
      if (k === "BACK") this.cur = this.cur.slice(0, -1);
      else if (k === "ENTER") { if (this.cur.length < 5) { this.card.msg("Five letters, please"); return; } Object.assign(this, { answer: this.cur, cur: "", setting: false }); }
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
  click(e) { const b = e.target.closest("[data-k]"); if (b) this.key(b.dataset.k); }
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
      <div class="col"><div class="clue">${p.n} ${p.d}: ${esc(p.clue)}</div><div class="kb s">${row("QWERTYUIOP")}${row("ASDFGHJKL")}${row("ZXCVBNM<")}</div>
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
    else if (k) { this.key(k.dataset.k); return; }
    else return;
    this.save(); this.draw();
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
const RARE_PTS = [10, 30, 60, 100], RARE_TIER = ["Common", "Good", "Rare", "Deep cut"];
const RARE = `Name a planet in our solar system|Earth,Mars,Jupiter,Saturn|Venus,Mercury|Neptune,Uranus|
Name a Canadian province or territory|Alberta,Ontario,British Columbia/BC,Quebec|Manitoba,Saskatchewan,Nova Scotia|New Brunswick,Newfoundland and Labrador/Newfoundland,Prince Edward Island/PEI|Yukon,Nunavut,Northwest Territories/NWT
Name a US state that touches Canada|Washington,Montana,Michigan,New York,Alaska|Maine,Minnesota,North Dakota,Idaho,Vermont|New Hampshire,Ohio,Pennsylvania|
Name an NHL team|Oilers,Maple Leafs/Leafs,Canadiens/Habs,Bruins,Rangers,Flames|Penguins,Blackhawks,Red Wings,Canucks,Lightning,Kings,Golden Knights,Avalanche|Senators,Jets,Stars,Wild,Flyers,Capitals,Panthers,Islanders,Devils,Sabres,Blues|Predators,Hurricanes,Kraken,Ducks,Sharks,Blue Jackets,Mammoth
Name an MLB team|Dodgers,Yankees,Blue Jays,Red Sox,Cubs|Giants,Mets,Braves,Astros,Cardinals,Phillies|Mariners,Padres,Tigers,Orioles,Twins,Brewers,Rangers,Angels,Guardians,White Sox,Reds|Pirates,Royals,Rockies,Marlins,Rays,Diamondbacks,Nationals,Athletics/As
Name a color of the rainbow|Red,Blue,Green,Yellow|Orange,Purple|Indigo,Violet|
Name an ocean|Pacific,Atlantic|Indian,Arctic|Southern/Antarctic|
Name a continent|Africa,Asia,Europe,North America|South America,Australia/Oceania|Antarctica|
Name a red fruit|Apple,Strawberry,Cherry|Raspberry,Watermelon,Tomato|Cranberry,Pomegranate|Lychee,Currant/Red currant,Goji,Dragon fruit,Rambutan
Name a dog breed|Labrador/Lab,Golden Retriever,German Shepherd,Poodle,Bulldog|Beagle,Husky,Chihuahua,Dachshund,Boxer,Pug|Corgi,Rottweiler,Shih Tzu,Great Dane,Border Collie,Doberman,Yorkie/Yorkshire Terrier|Basenji,Vizsla,Weimaraner,Samoyed,Shiba Inu,Newfoundland,Saint Bernard/St Bernard,Akita,Whippet,Bernese Mountain Dog/Bernese
Name a Disney animated movie|Frozen,The Lion King/Lion King,Moana,Aladdin|Cinderella,Encanto,Tangled,Beauty and the Beast,The Little Mermaid/Little Mermaid,Zootopia|Mulan,Pocahontas,Bambi,Dumbo,Snow White,Peter Pan,Wish,Raya and the Last Dragon/Raya|Hercules,Tarzan,Bolt,Lilo and Stitch,Big Hero 6,Wreck-It Ralph,The Jungle Book/Jungle Book,Pinocchio,Fantasia,The Emperors New Groove/Emperors New Groove,Treasure Planet,Atlantis,Brother Bear,Meet the Robinsons,Robin Hood,Strange World
Name a Pixar movie|Toy Story,Cars,Finding Nemo,Up,Inside Out|Monsters Inc,Coco,The Incredibles/Incredibles,Ratatouille,WALL-E|Brave,Luca,Soul,Onward,Turning Red,Elemental,Finding Dory|A Bugs Life/Bugs Life,The Good Dinosaur/Good Dinosaur,Elio,Lightyear,Monsters University
Name a green vegetable|Broccoli,Lettuce,Peas,Cucumber,Spinach|Green beans/Beans,Celery,Kale,Zucchini,Asparagus|Brussels sprouts,Cabbage,Green pepper,Avocado,Okra,Edamame|Bok choy,Artichoke,Leek,Kohlrabi,Arugula,Chard,Collards,Fennel
Name an animal that lives in the ocean|Shark,Whale,Dolphin,Octopus,Fish|Jellyfish,Seal,Starfish/Sea star,Crab,Turtle/Sea turtle|Squid,Lobster,Seahorse,Stingray/Ray,Walrus,Orca,Clownfish,Eel|Narwhal,Manatee,Sea otter,Nudibranch,Barracuda,Anglerfish,Sea urchin,Krill,Beluga,Swordfish,Marlin,Pufferfish/Puffer
Name a musical instrument|Piano,Guitar,Drums/Drum,Violin|Trumpet,Flute,Saxophone,Cello,Clarinet|Harp,Trombone,Ukulele,Tuba,Harmonica,Banjo,Xylophone,Accordion,Keyboard,Bass|Oboe,Bassoon,Viola,Piccolo,French horn,Mandolin,Sitar,Bagpipes,Didgeridoo,Triangle,Tambourine,Glockenspiel,Harpsichord
Name a country in Europe|France,Germany,Italy,Spain,England/United Kingdom/UK|Portugal,Greece,Ireland,Netherlands/Holland,Switzerland,Sweden,Norway|Poland,Belgium,Austria,Denmark,Finland,Iceland,Scotland,Ukraine,Croatia,Czechia/Czech Republic|Albania,Andorra,Belarus,Bosnia,Bulgaria,Estonia,Hungary,Latvia,Liechtenstein,Lithuania,Luxembourg,Malta,Moldova,Monaco,Montenegro,North Macedonia/Macedonia,Romania,San Marino,Serbia,Slovakia,Slovenia,Vatican City/Vatican,Kosovo,Wales,Cyprus
Name a kind of tree|Oak,Pine,Maple,Palm|Birch,Apple,Spruce,Willow,Cedar,Redwood|Elm,Ash,Fir,Poplar,Aspen,Cherry,Cypress,Sequoia,Magnolia|Baobab,Sycamore,Hickory,Juniper,Larch,Tamarack,Yew,Eucalyptus,Banyan,Beech,Alder,Hemlock,Dogwood,Ginkgo
Name a breakfast food|Pancakes,Eggs,Cereal,Bacon,Toast|Waffles,Oatmeal,French toast,Sausage,Bagel|Muffin,Yogurt,Hash browns,Granola,Croissant,Omelette/Omelet|Crepes,Grits,Porridge,Eggs Benedict,Frittata,Biscuits,Scone,Smoothie,Breakfast burrito,Danish,Quiche
Name a pizza topping|Pepperoni,Cheese,Mushrooms,Sausage|Green peppers/Peppers,Onions,Olives,Pineapple,Ham,Bacon|Spinach,Tomatoes,Chicken,Jalapenos,Beef,Basil|Anchovies,Artichokes,Feta,Garlic,Arugula,Prosciutto,Salami,Capers,Shrimp,Broccoli,Corn
Name a superhero|Spider-Man/Spiderman,Batman,Superman,Iron Man|Wonder Woman,Captain America,Hulk,Thor,Black Panther,Flash|Aquaman,Wolverine,Black Widow,Ant-Man/Antman,Captain Marvel,Doctor Strange,Green Lantern,Hawkeye|Cyclops,Storm,Daredevil,Deadpool,Shazam,Falcon,Vision,Scarlet Witch,Green Arrow,Robin,Supergirl,Nightwing,Groot,Rocket,Gamora,Silver Surfer,Moon Knight,Ms Marvel
Name a farm animal|Cow,Pig,Chicken,Horse,Sheep|Goat,Duck,Donkey,Turkey|Rooster,Llama,Alpaca,Goose,Rabbit,Ox|Mule,Bison,Yak,Emu,Ostrich,Water buffalo,Guinea fowl,Peacock,Quail
Name a sport played with a ball|Soccer,Basketball,Football,Baseball,Tennis|Volleyball,Golf,Rugby|Cricket,Bowling,Softball,Dodgeball,Ping pong/Table tennis,Lacrosse|Handball,Water polo,Polo,Squash,Racquetball,Pickleball,Croquet,Billiards/Pool,Kickball,Netball,Bocce,Jai alai
Name something in a kitchen|Fridge/Refrigerator,Stove,Oven,Sink,Microwave|Toaster,Dishwasher,Spoon,Fork,Knife,Plate,Pan|Kettle,Blender,Spatula,Cutting board,Pot,Cup,Bowl|Whisk,Colander,Ladle,Grater,Peeler,Tongs,Rolling pin,Can opener,Apron,Oven mitt,Strainer
Name a body part|Head,Arm,Leg,Hand,Foot,Eye|Nose,Ear,Mouth,Knee,Elbow,Finger|Shoulder,Toe,Neck,Chin,Wrist,Ankle,Heart,Brain,Thumb|Spleen,Femur,Pancreas,Kidney,Liver,Clavicle,Tibia,Uvula,Earlobe,Eyebrow,Knuckle,Lung,Spine
Name a shape|Circle,Square,Triangle,Rectangle|Star,Heart,Oval,Diamond|Pentagon,Hexagon,Octagon,Cube,Sphere|Rhombus,Trapezoid,Parallelogram,Heptagon,Decagon,Pyramid,Cylinder,Cone,Crescent,Ellipse,Kite
Name a Winter Olympic sport|Hockey,Figure skating,Skiing,Snowboarding|Speed skating,Bobsled,Curling,Luge|Ski jumping,Biathlon,Skeleton,Short track|Nordic combined,Cross-country skiing,Freestyle skiing,Moguls,Slalom,Ski mountaineering
Name a dinosaur|T-Rex/Tyrannosaurus/Tyrannosaurus Rex,Triceratops,Stegosaurus,Velociraptor/Raptor|Brachiosaurus,Pterodactyl,Spinosaurus,Diplodocus|Ankylosaurus,Brontosaurus,Allosaurus,Parasaurolophus,Iguanodon|Pachycephalosaurus,Edmontosaurus,Albertosaurus,Carnotaurus,Dilophosaurus,Gallimimus,Compsognathus,Therizinosaurus,Argentinosaurus,Giganotosaurus,Oviraptor,Microraptor
Name a city or town in Alberta|Edmonton,Calgary|Red Deer,Lethbridge,Banff,Fort McMurray|Medicine Hat,Grande Prairie,St Albert,Sherwood Park,Jasper,Airdrie,Spruce Grove,Canmore|Camrose,Lloydminster,Leduc,Okotoks,Cochrane,Brooks,Wetaskiwin,Cold Lake,Lacombe,Fort Saskatchewan,Beaumont,Stony Plain,Drumheller,Hinton
Name a country in South America|Brazil,Argentina,Peru,Chile,Colombia|Venezuela,Ecuador,Bolivia|Uruguay,Paraguay|Guyana,Suriname,French Guiana
Name a candy bar|Snickers,Kit Kat,Twix,Mars,Hershey|Reeses,Milky Way,Coffee Crisp,Aero,Crunch|Oh Henry,Caramilk,3 Musketeers/Three Musketeers,Butterfinger,Wunderbar,Mr Big,Smarties|Eat-More/Eat More,Big Turk,Baby Ruth,Payday,Almond Joy,Mounds,Crispy Crunch,Mirage,Skor,Heath,100 Grand,Toblerone
Name a board game|Monopoly,Chess,Scrabble,Checkers,Clue|Sorry,Candy Land,Battleship,Connect Four,Trouble,Game of Life/Life|Risk,Operation,Guess Who,Snakes and Ladders,Jenga,Pictionary,Catan/Settlers of Catan|Ticket to Ride,Backgammon,Mancala,Othello,Stratego,Carcassonne,Pandemic,Scattergories,Boggle,Trivial Pursuit,Cranium,Mouse Trap,Hungry Hungry Hippos,Azul,Wingspan,Go
Name a bird|Robin,Eagle,Owl,Parrot,Penguin,Crow|Blue jay,Cardinal,Duck,Pigeon,Hawk,Flamingo,Hummingbird|Goose,Swan,Peacock,Seagull,Woodpecker,Ostrich,Sparrow,Chickadee,Magpie,Loon,Pelican,Turkey|Albatross,Puffin,Toucan,Kingfisher,Heron,Crane,Kiwi,Emu,Raven,Falcon,Osprey,Condor,Vulture,Wren,Finch,Starling,Oriole,Nuthatch,Ptarmigan,Cassowary,Kookaburra
Name a pasta shape|Spaghetti,Macaroni,Penne,Lasagna|Fettuccine,Ravioli,Rotini,Linguine,Bow tie/Farfalle|Rigatoni,Tortellini,Ziti,Shells,Angel hair,Gnocchi|Orzo,Orecchiette,Fusilli,Pappardelle,Ditalini,Cavatappi,Bucatini,Conchiglie,Gemelli,Manicotti,Cannelloni,Radiatori,Tagliatelle,Campanelle,Vermicelli
Name something yellow|Banana,Sun,Lemon,School bus/Bus|Corn,Cheese,Duckling,Taxi,Pencil,Sunflower|Butter,Mustard,Egg yolk/Yolk,Pineapple,Canary,Bee,Daffodil|Dandelion,Lightning,Saffron,Tennis ball,Minion,Pikachu,Big Bird,SpongeBob,Highlighter,Rubber duck,Gold
Name a Harry Potter character|Harry,Hermione,Ron,Dumbledore,Voldemort|Hagrid,Snape,Draco/Malfoy,Neville,Ginny|Dobby,Sirius,Luna,McGonagall,Fred,George,Lupin|Hedwig,Bellatrix,Cedric,Cho,Dudley,Petunia,Vernon,Filch,Flitwick,Sprout,Trelawney,Moody,Lockhart,Kreacher,Fawkes,Tonks,Percy,Quirrell,Umbridge,Lucius,Peeves,Moaning Myrtle/Myrtle,Scabbers,Crookshanks,Buckbeak,Slughorn,Grindelwald
Name something at the beach|Sand,Water,Waves,Towel,Umbrella|Sunscreen,Seashells/Shells,Bucket,Shovel,Surfboard,Sandcastle|Lifeguard,Seagull,Crab,Swimsuit,Sunglasses,Cooler,Beach ball,Kite|Pier,Driftwood,Seaweed,Boardwalk,Flip flops,Snorkel,Tide pool,Lighthouse,Starfish,Jellyfish,Volleyball,Sandals`
  .split("\n").map((line) => { const [q, ...tiers] = line.split("|"); return { q, tiers: tiers.map((t) => t ? t.split(",").map((a) => a.split("/")) : []) }; });
const norm = (s) => s.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9 ]/g, "").replace(/^the /, "").replace(/ /g, "").replace(/(es|s)$/, "");
function near(a, b) {   // at most one typo for longer answers
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 5 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, d = 0;
  while (i < a.length && j < b.length) { if (a[i] === b[j]) { i++; j++; continue; } if (++d > 1) return false; if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; } }
  return d + (a.length - i) + (b.length - j) <= 1;
}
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
    Object.assign(this, { day: today(), practice, qs: idx.slice(0, 7), n: 0, got: [], typed: "", showing: false });
    this.save();
  }
  save() { const { day, practice, qs, n, got, typed, showing } = this; store.set("rare", { day, practice, qs, n, got, typed, showing }); }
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
      <div class="kb">${row("QWERTYUIOP")}${row("ASDFGHJKL")}${row(">ZXCVBNM<")}<div class="kr"><button class="k sp" data-k=" ">space</button><button class="k w" data-k="PASS">Pass</button></div></div></div>`);
    this.status();
    const bar = this.card.root.querySelector(".rbar span");
    this.tick = setInterval(() => {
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
    for (const fuzzy of [false, true])   // exact spellings first, then allow one typo
      for (let tier = 0; tier < 4; tier++) for (const a of Q.tiers[tier] || []) if (a.some((s) => (fuzzy ? near(norm(s), t) : norm(s) === t))) return this.answer({ a: a[0], tier, pts: RARE_PTS[tier] });
    const m = this.card.root.querySelector(".rmsg"); if (m) m.textContent = `"${this.typed.trim()}" isn't on the list. Keep trying!`;
    this.typed = ""; const el = this.card.root.querySelector(".rin"); if (el) el.innerHTML = "<em>type an answer</em>";
  }
  answer(g) { this.destroy(); this.got[this.n] = g; this.typed = ""; this.showing = true; this.save(); this.draw(); }
  reveal(Q) {
    const g = this.got[this.n];
    this.card.stage(`<div class="col rf"><div class="rq">${esc(Q.q)}</div>
      <div class="big">${g ? `${esc(g.a)}: ${RARE_TIER[g.tier]}, +${g.pts}` : "No answer this time"}</div>
      <div class="rall">${Q.tiers.map((t, i) => t.length ? `<div><h3>${RARE_TIER[i]} · ${RARE_PTS[i]}</h3>${t.map((a) => `<span class="${g && g.a === a[0] ? "me" : ""}">${esc(a[0])}</span>`).join("")}</div>` : "").join("")}</div>
      <button class="pill on" data-next="1">${this.n === 6 ? "See my score" : "Next question"}</button></div>`);
    this.status();
  }
  next() { this.showing = false; this.n++; this.save(); this.draw(); }
  finish() {
    const tot = this.total(), best = store.get("rare-best", 0);
    if (!this.practice && !this.saved) { this.saved = true; if (tot > best) store.set("rare-best", tot); }
    this.card.stage(`<div class="col rf"><div class="rq">${tot} points</div>
      <div class="rsum">${this.got.map((g, i) => `<div><b>${esc(RARE[this.qs[i]].q)}</b><span>${g ? `${esc(g.a)} · +${g.pts}` : "—"}</span></div>`).join("")}</div>
      <div class="info">${this.practice ? "Practice round." : `Best daily score: ${Math.max(tot, best)}. A new dive tomorrow.`}</div>
      <button class="pill on" data-again="1">Another round</button></div>`);
    this.card.msg(this.practice ? "Practice round done" : "Today's dive done");
  }
  click(e) {
    if (e.target.closest("[data-next]")) return this.next();
    if (e.target.closest("[data-again]")) return this.act();
    const b = e.target.closest("[data-k]"); if (b) this.key(b.dataset.k);
  }
}

const MAKERS = { wordle: Wordle, sudoku: Sudoku, ttt: TicTacToe, cross: Crossword, search: WordFinder, rare: RareFinds };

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
      r.querySelector(".acts").addEventListener("click", (e) => { const b = e.target.closest("[data-act]"); if (b && this._g) this._g.act(b.dataset.act); });
      r.querySelector(".stage").addEventListener("click", (e) => {
        if (this._g) return this._g.click(e);
        const t = e.target.closest("[data-game]"); if (t) this._open(t.dataset.game);
      });
    }
    this._fit(); this._winH = () => this._fit(); window.addEventListener("resize", this._winH);
    this._keyH = (e) => { if (!this._g?.key || !this.isConnected || e.composedPath().some((n) => /^(INPUT|TEXTAREA)$/.test(n.tagName || "")) || e.ctrlKey || e.metaKey || e.altKey) return; const k = e.key === "Backspace" ? "BACK" : e.key === "Enter" ? "ENTER" : e.key.length === 1 ? e.key.toUpperCase() : ""; if (k) { e.preventDefault(); this._g.key(k); } };
    window.addEventListener("keydown", this._keyH);
    const last = store.get("open", "");
    if (MAKERS[last]) this._open(last); else this._menu();
  }
  disconnectedCallback() { this._g?.destroy?.(); window.removeEventListener("resize", this._winH); window.removeEventListener("keydown", this._keyH); }
  _fit() { const w = this.shadowRoot?.querySelector(".wrap"); if (w) w.style.height = `${Math.max(400, window.innerHeight - Math.max(0, this.getBoundingClientRect().top))}px`; }
  stage(html) { this.root.querySelector(".stage").innerHTML = html; }
  msg(t) { this.root.querySelector(".msg").textContent = t || ""; }
  acts() { this.root.querySelector(".acts").innerHTML = (this._g?.acts() || []).map((a) => `<button class="pill ${a.on ? "on" : ""}" data-act="${a.id}">${esc(a.label)}</button>`).join(""); }
  _menu() {
    this._g?.destroy?.();
    this._g = null; store.set("open", "");
    this.root.querySelector(".back").hidden = true; this.root.querySelector("h1").textContent = "Games"; this.msg(""); this.acts();
    this.stage(`<div class="menu">${GAMES.map((g) => `<button class="tile" data-game="${g.id}"><span class="ic" style="background:${g.color}"><ha-icon icon="${g.icon}"></ha-icon></span><b>${g.name}</b><small>${g.blurb}</small></button>`).join("")}</div>`);
  }
  _open(id) {
    const g = GAMES.find((x) => x.id === id); if (!g) return;
    this._g?.destroy?.(); store.set("open", id);
    this.root.querySelector(".back").hidden = false; this.root.querySelector("h1").textContent = g.name;
    try { this._g = new MAKERS[id](this); } catch (err) { console.warn("wall-games: starting fresh", err); store.set(id, null); this._g = new MAKERS[id](this); }
    this.acts(); this._g.draw();
  }
}
if (!customElements.get("wall-games-card")) customElements.define("wall-games-card", WallGames);
window.customCards = window.customCards || [];
window.customCards.push({ type: "wall-games-card", name: "Wall games", description: "Simple touch games for the family wall" });
})();
