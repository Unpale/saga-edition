/**
 * The galaxy's gazetteer: every named system a map of the galaxy places, as facts only: its name, its square of the standard grid (A to X by 1 to 22)
 * and the region the listing gives it. One line a system: name|square|region (d Deep Core, c Core Worlds, l Colonies, i Inner Rim, e Expansion Region,
 * m Mid Rim, o Outer Rim, u Unknown Regions, w Wild Space, h Hutt Space, which is no rule region: its region is read off its place). The listing gives
 * no place inside a square. Where the map itself prints a system (its dot and its name), the place of the dot was measured off the map and stands in
 * the line after the region: name|square|region|x|y, in squares from the corner of A-1. The others, which the map does not print, are set out inside
 * their square by their name, the same every time, where the square's own share of its region lies if it can be (`approx`). A known world
 * (worlds-data.mjs) stands where the chart puts it (galaxy-grid.mjs SPOTS, measured the same way). Loaded only when the star chart asks for it.
 */
import { WORLDS } from "./worlds-data.mjs";
import { parseSquare, squareName, placeOfWorld, squareOfWorld, regionOf, SPOTS } from "./galaxy-grid.mjs";

/** Systems the listing names otherwise than the known worlds are named: the listing's name, and the known worlds in that system. */
export const ALSO = {"Bestine":["Bestine IV"],"Cadomai":["Cadomai Prime"],"Mon Calamari":["Dac"],"Endor":["The Forest Moon of Endor"],"Iktotchon":["Iktotch"],"Malachor":["Malachor V"],"Nal Hutta & Nar Shaddaa":["Nar Shaddaa"],"Onderon & Dxun":["Onderon","Dxun"],"Rakata Prime":["Lehon"],"Raxus":["Raxus Prime"],"Telos":["Telos IV"],"Yavin":["Yavin 4"]};

const REGIONS = { d: "deepCore", c: "core", l: "colonies", i: "innerRim", e: "expansion", m: "midRim", o: "outerRim", u: "unknown", w: "wildSpace" };
const hash = text => { let h = 2166136261; for ( const c of String(text) ) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0; return h; };

/** The listing as it is kept: [name, square, region letter]. */
export const listed = () => DATA.split("\n").map(line => line.split("|"));

/**
 * The systems of one square set out inside it: each in a cell of its own, taken in an order made from the names, in the part of the square where
 * its region lies if such a cell is free. `taken`: places already held there (the known worlds).
 * @returns {Map<string, {x: number, y: number}>}
 */
export function setOut(square, entries, taken = [], region = regionOf) {
  const s = parseSquare(square), n = entries.length + taken.length, side = Math.max(2, Math.ceil(Math.sqrt(n * 1.6))), cells = [], out = new Map();
  for ( let j = 0; j < side; j++ ) for ( let i = 0; i < side; i++ ) { const x = s.col - 1 + ((i + 0.5) / side), y = s.row - 1 + ((j + 0.5) / side); cells.push({ x, y, zone: region({ x, y }), free: !taken.some(t => (Math.abs(t.x - x) < 0.5 / side) && (Math.abs(t.y - y) < 0.5 / side)) }); }
  for ( const e of [...entries].sort((a, b) => (hash(a.name) - hash(b.name)) || a.name.localeCompare(b.name)) ) {
    const h = hash(e.name + "/"), free = cells.filter(c => c.free), fit = free.filter(c => c.zone === e.region), pool = fit.length ? fit : free.length ? free : cells, c = pool[h % pool.length];
    c.free = false;
    // (A little off the cell's middle, so a full square is not a lattice.)
    out.set(e.name, { x: c.x + ((((h >>> 8) % 100) / 100) - 0.5) * (0.5 / side), y: c.y + ((((h >>> 16) % 100) / 100) - 0.5) * (0.5 / side) });
  }
  return out;
}

let made = null;
/**
 * Every system: { name, square, region, x, y (on the grid, in squares from the corner of A-1), approx, known (the known worlds there, by slug), also
 * (their names, to be found by) }. Made once.
 */
export function gazetteer() {
  if ( made ) return made;
  const bySlug = new Map(WORLDS.map(w => [w.name.toLowerCase(), w])), bySquare = new Map(), all = [];
  for ( const [name, sq, code, px, py] of listed() ) {
    const names = ALSO[name] ?? [name], worlds = names.map(n => bySlug.get(n.toLowerCase())).filter(Boolean), at = worlds.length ? placeOfWorld(worlds[0]) : null;
    // (A known world's own square, where the listing has another.)
    // (And a printed system's is the square its dot lies in.)
    const square = (worlds.length && squareOfWorld(worlds[0])) || ((px !== undefined) ? squareName(Math.floor(Number(px)) + 1, Math.floor(Number(py)) + 1) : `${sq[0]}-${sq.slice(1)}`);
    const printed = (px !== undefined) && !worlds.length;
    const e = { name, square, region: REGIONS[code] ?? "", x: at?.x ?? (printed ? Number(px) : null), y: at?.y ?? (printed ? Number(py) : null), approx: !(printed || (worlds.length && SPOTS[worlds[0].name])), known: worlds.map(w => w.slug), also: worlds.map(w => w.name).filter(n => n !== name) };
    // (A known world keeps the region its book gives it.)
    if ( worlds.length && worlds[0].region ) e.region = worlds[0].region;
    all.push(e);
    if ( !bySquare.has(square) ) bySquare.set(square, []);
    bySquare.get(square).push(e);
  }
  for ( const [square, entries] of bySquare ) {
    const loose = entries.filter(e => e.x === null), placed = setOut(square, loose, entries.filter(e => e.x !== null));
    for ( const e of loose ) { const p = placed.get(e.name); e.x = Math.round(p.x * 1000) / 1000; e.y = Math.round(p.y * 1000) / 1000; if ( !e.region ) { const z = regionOf(e); e.region = ["unknown", "wildSpace", "beyond"].includes(z) ? "outerRim" : z; } }
  }
  // (A printed system of Hutt Space, which is no rule region: its region by its place.)
  for ( const e of all ) if ( !e.region ) { const zone = regionOf(e); e.region = ["unknown", "wildSpace", "beyond"].includes(zone) ? "outerRim" : zone; }
  return (made = all);
}

const DATA = `A-Foroon|R16|o
Aaeton|K9|c
Aargau|L10|c|11.399|9.201
Aargonar|Q7|m
Abafar|N5|o
Abbaji|H16|o
Abhean|R7|m|17.195|6.616
Abo Dreth|S3|o
Abraxas|K17|m
Abregado-rae|K13|c
Abridon|J18|o
Absit|I19|o
Adari|M9|i
Adarlon|M20|o
Adin|M7|e
Adoris|L17|m
Aduba|U11|o|20.335|10.153
Adumar|J6|w|9.056|5.479
Aeneid|T10|o
Aeten|J6|w|9.305|5.135
Af'El|S8|o
Affa|M13|i
Affavan|S12|h
Agamar|M5|o|12.454|4.804
Agon|T7|o
Aguarl|N15|e
Ahakista|K3|o
Ahch-To|E13|u|4.483|12.713
Aikhibba|P13|m
Ailon|N12|i|13.584|11.437
Ajan Kloss|L5|o|11.557|4.986
Akiva|P6|o|15.098|5.522
Akrit'tar|T9|o|19.901|8.331
Akuria|M5|o|12.339|4.121
Alakatha|M16|m
Alashan|J5|w
Alassa Major|O16|m
Alderaan|M10|c|12.292|9.063
Aldraig|M10|c
Alee|R9|h
Aleen|L7|m
Algara|P15|m
Algarian|Q15|m
Algnadesh|O9|i
Algor|S6|o
Alland|K10|c
Allanteen|O14|e|14.456|13.065
Allyuen|K18|o
Almania|S5|o|18.168|4.059
Almas|P14|e
Alpheridies|O8|e|14.609|7.166
Alsakan|L9|c|11.171|8.893
Altier|O13|e
Altor|U13|o
Altratonne|S7|o
Alui|O17|m
Alzoc|P19|o|15.433|18.434
Amarin|S6|o
Ambria|O10|i|14.703|9.143
Ammuud|S4|o
Anantapar|K18|o
Anaxes|L9|c|11.408|8.753
Andalasa|P18|o
Andalia|O9|i
Andara|L13|c|11.974|12.16
Andelm IV|Q19|o|14.302|18.739
Ando|Q15|m|16.255|14.976
Andooweel|R16|o
Andosha|P15|m
Anemcoro|K5|o
Angor|K4|o
Angratha|L18|m
Ank Kit'aar|O15|m
Ankus|I7|m|8.38|6.196
Annaj|H16|o
Anoat|K18|o
Anobis|L7|m
Anorelga|K3|o
Anoth|J20|w|9.262|19.978
Ansion|I6|m|8.929|6.002
Anstares|L17|m
Antar|N12|i|13.825|11.105
Anteevy|P7|m|15.593|6.364
Antemeridias|R7|o
Antipose|U8|o
Antiquity|L18|m
Anturus|L18|m
Anx Minor|L4|o
Anzat|R7|m|17.796|6.919
Apatros|Q16|o
Aphran|K8|i
Aquaris|N7|e
Aquella|L17|m
Aquilae|N12|l
Arabanth|O9|i
Aradia|K10|c
Arami|T13|o|19.361|12.834
Arat Fraca|M12|l
Arbra|N17|o|13.796|16.682
Arcan|R6|o
Archais|O9|i
Arda|Q6|o|16.559|5.183
Argai|S6|o
Argai Minor|M9|l
Argazda|N4|o|13.501|3.754
Argovia|S14|m
Argus|P16|m
Aridus|O14|e|14.656|13.21
Aris|K5|o
Arkam|M14|i
Arkania|M8|l|12.094|7.988
Arkanis|R17|o
Arkuda|Q6|o
Arleen|T8|o
Arporatal-Lanin|K18|m
Arrgaw|N16|e
Artesia|P11|e
Aruza|I14|e
Asation|K3|o
Ashas Ree|R5|o
Askaj|M20|o|12.22|19.662
Asmeru|L17|m
Asmeru Anomaly|L17|m
Asrat|N8|i
Ast Kikorie|H16|o
Atapap I|N12|i
Atchorb|S3|o
Athiss|R4|o
Atollon|U7|o
Ator|M10|c
Atorra|Q5|o
Atravis|L19|o|11.711|18.458
Atrisia|J12|c|9.67|11.868
Atron|L18|m
Attahox|P12|e|15.744|11.171
Atzerri|M13|i|12.892|12.945
Austan|R16|o
Avenelle|P9|m
Averam|M18|o
Avidich|E8|u
Axxila|O5|o|14.128|4.848
Aylayl|S12|h
Azbrian|L12|c
Aztubek|K18|o
Azure|P8|m|15.485|7.273
Azzameen Station|N17|o
B-Foroon|R16|o
B'trilla|Q5|o
Babbadod|N14|i
Bacrana|O14|e|14.82|13.66
Bahalian|P18|o
Bajic|P18|o
Bakura|G16|w|6.616|15.71
Balamak|Q9|m|16.612|8.572
Baldavia|O9|i
Balis-Baurgh|K16|m
Balmorra|M10|l
Balnab|L7|m
Balosar|L12|c|11.672|11.519
Baltizaar|K7|m
Ban-Satir|S4|o
Bandomeer|O6|o
Bannistar Station|O15|m|14.837|14.728
Barab|U12|o|20.044|11.959
Baraboo|M11|c
Baradas|L8|l
Barcaria|K16|m
Bardotta|J13|l|9.809|12.456
Barenth|K8|e
Barison|Q6|o
Barkhesh|K19|o
Barlok|L8|i
Baroli|N14|e
Baros|U7|o|20.422|6.439
Barseg|S6|o
Basilisk|L9|c
Bassadro|L13|l
Bastion|K3|o|10.105|2.537
Bastooine|I17|m
Bator Bai|L18|m
Batorine|J9|l
Batuu|H15|o
Baummu|U8|o
Bavva|K18|o
Begeren|R4|o
Belasco|O11|e|14.855|10.37
Belassar|J8|e
Belazura|M13|l
Belderone|R6|o|17.773|5.876
Belgaroth|K13|c
Belkadan|L1|o|11.618|0.912
Bellassa|M11|c|12.826|10.53
Belnar|M9|l
Belsavis|L18|o|11.402|17.168
Belshar Othacuu|J7|m|9.271|6.38
Beltrix III|M14|i
Bendeluum|K18|o
Bengat|J8|i
Berchest|N8|i|13.095|7.727
Beris|Q13|m
Berri|N9|i
Berrol's Donn|K19|o|10.17|18.213
Besberra|L20|o
Bescane|K3|o|10.113|2.918
Besero|L10|d
Besnia|N12|l
Bespin|K18|o|10.05|17.47
Bestine|M14|i
Betha|P4|o
Betshish|P5|o
Bettel|K18|o
Bextar|J4|o
Bhargebba|R4|o
Bheriz|U10|o
Biewa|S4|o
Biitu|K5|o
Bilbringi|J8|i|9.785|7.389
Bimin Three|N15|e
Bimmiel|N4|o|13.317|3.386
Bimmisaari|R9|m|17.781|8.149
Birgis|M3|o|12.822|2.502
Bisellia|K4|o
Bissillirus|Q10|m
Bith|M18|o
Blenjeel|Q15|m
Blimph|Q10|m
Bnar|K3|o
Bogden|M8|i|12.051|7.244
Bogo Rai|E8|u
Bomis Koori|K16|m
Bonadan|S3|o|18.393|2.986
Boonta|S8|o|18.451|7.51
Boordii|N7|e
Bootana Shagplan|S10|h
Boranda|R14|m
Borao|M14|i
Borgo Prime|M6|o|12.728|5.272
Borkyne|L15|e
Borleias|K9|l|10.584|8.371
Boro-borosa|L18|m
Borosk|K5|o|10.054|4.44
Bortras|M18|o
Bosph|Q3|o
Bosthirda|R5|o
Botajef|O6|o
Bothawui|R14|m|17.218|13.341
Botor|K12|c|10.812|11.674
Boudolayz|N12|l
Bovo Yagen|O13|e
Boz Pity|S9|m|18.04|8.406
Bpfassh|M19|o
Brentaal|L9|c|11.603|8.643
Bresnia|Q14|m
Brevost|O15|e
Bri'ahl|I17|o|8.557|16.739
Brigia|T6|o
Brochiib|S3|w
Brodo Asogi|J4|o
Broest|L10|c
Bronsoon|P6|o
Brosi|S3|o
Bryexx|M13|l
Bryx|R8|m
Bseto|P7|m
Buchich|U6|o
Budpock|R7|o
Bunduki|H16|o|7.249|15.305
Burnin Konn|K18|o
Burska|I7|m
Byblos|M12|l|12.493|11.775
Byss|K11|d|10.518|10.824
C-Foroon|R16|o
Caamas|M9|c|12.134|8.93
Cademimu|M6|o
Cadinth|S6|o|18.281|5.398
Cadma|T8|o
Cadomai|R3|o|17.678|2.876
Cal-Seti|K10|c
Calfa|O9|i
Callos|M17|o
Calonica|K16|e
Caltinia|L17|m
Calus|L15|i
Caluula|T6|o|19.136|5.689
Cambria|L10|d
Camden|O5|o
Candoria|J13|l
Cantonica|S4|o|18.371|3.146
Cantras Gola|J4|o
Cantros|J20|o
Capella|Q6|o
Capza|K4|o
Carcel|O8|e
Carest|N8|i
Cargamalis|K18|m
Carida|M9|l|12.514|8.406
Carlac|K5|o
Carlania|O9|i
Carnovia|S12|h
Carosi|P4|o
Carratos|K8|i
Carsanza|L17|m
Cartao|O8|e|14.766|7.59
Casfield|Q7|m
Cassander|K5|o
Castell|M9|l|12.391|8.2
Cathar|N6|o
Cato Neimoidia|N11|l|13.18|10.37
Celanon|O6|o|14.686|5.112
Celdaru|I8|e
Celegia|O10|e|14.875|9.667
Celwis|F8|u
Centares|R7|m|17.382|6.349
Cerea|I16|m|8.574|15.644
Cerenia|N15|e
Cezith|K4|o
Ch'hodos|R4|o
Chad|R7|o|17.809|6.328
Chalacta|R10|m|17.545|9.211
Chalcedon|I16|m|8.884|15.388
Challon|L9|c
Chamble|Q10|m
Chamm|M12|c
Champala|L8|i|11.711|7.709
Chandaar|S6|o
Chandrila|L9|c
Chanosant|O11|e
Chardaan|N13|i|13.336|12.995
Charra|P14|e
Charros|R9|m|17.13|8.287
Charubah|O9|i
Chasin|M12|c
Chazwa|M8|i|12.996|7.942
Cheelit|I16|m
Cheku|O15|e
Chenowei|Q5|o
Cheruba|O9|i
Chibias|K17|m
Chiron|T7|o
Chokan|Q13|m
Cholganna|T5|o
Chorax|N11|l
Chosper|O9|i
Christophsis|Q16|o|16.764|15.76
Chroma Zed|Q12|m
Chryya|M17|m
Churruma|J5|o
Cilpar|L13|l
Cioral|F8|u
Circumtore|S12|h|18.084|11.447
Cirrus|J6|o
Cirus|R17|o
Ciutric|N5|o|13.515|4.252
Clantaano|U12|o
Cmaoli Di|M17|o
Coachelle|P10|m
Codia|H15|m|7.588|14.209
Colla IV|N9|i|13.422|8.077
Colonial Station Cam'co|F8|u
Colonial Station Chaf|F9|u
Columex|R6|o|17.751|5.725
Columus|M11|c|12.328|10.297
Comkin V|N7|i
Commenor|N10|l|13.309|9.986
Comra|J5|o|9.7|4.916
Cona|O11|i|14.267|10.202
Concord Dawn|O7|m|14.494|6.512
Condular|M12|c
Constancia|K12|d
Contruum|O8|m|14.968|7.61
Coonee|O15|e
Copero|F9|u
Cophrigin|T7|o
Copperline|K16|e
Corann|M9|c
Corbett CLuster|I17|m
Corbos|R5|o
Corellia|M11|c|12.573|10.862
Corlass|S6|o
Cormit|F8|u
Corroth|N9|l
Corsin|M7|e|12.897|6.667
Cortina|K12|c
Corulag|L9|c
Coruscant|L9|c|11.02|8.98
Corva Yag|N20|o
Corvanni IV|N9|i
Corvis Minor|N5|o
Cotellier|N20|o|13.732|19.398
Council|K18|o
Coveway|I18|o
Craci|R4|o
Crait|N17|o|13.482|16.448
Crakull|G10|u
Cranan|R16|o
Criton's Point|K3|o
Crovna|L17|m
Crustai|H8|u
Crystan|L12|d
Csaus|F9|u
Csilla|F8|u|5.069|7.78
Cularin|P14|e|15.093|13.518
Cuvacia|K13|c
Cyax|S11|h
Cybloc|R7|o
Cyborrea|S9|h|18.356|8.818
Cyimarra|L17|m
Cyphar|L17|m|11.086|16.447
Cyrillia|O12|e|14.698|11.93
D'ian|S3|o
D'Qar|O17|o|14.373|16.853
D'rinba|K17|m
Daalang|Q12|m|16.667|11.72
Daan/Melida|P17|o
Dachat|K9|c
Dactruria|J4|o
Daemen|M16|e
Dagary Minor|M8|i
Dagelin Minor|T8|o
Dagobah|M19|o|12.638|18.511
Dahrtag|J13|c
Dakshee|M9|l
Dalchon|R17|o
Dalcretti|O8|i
Dalisor|K17|m
Dalron|J6|m
Daluuj|U13|o|20.323|12.146
Damendine|U6|o
Damoria|N11|l
Dankayo|L9|l
Danteel|M12|c
Dantooine|L4|o|11.02|3.42
Danuta|S9|m
Darada|K9|c
Darek|N11|l
Dargulli|N14|i|13.059|13.421
Darkknell|M17|o|12.885|16.547
Darlyn Boda|K18|o
Dartessex IV|N10|i
Daruvvia|O9|i
Dasoor|K18|m
Datar|L8|i|11.556|7.377
Dathomir|O6|o|14.14|5.379
Daupherm|K12|c|10.959|11.704
Davirien|R3|o
Dela|T8|o
Delacrix|T9|o|19.527|8.143
Delephr|J4|o
Dellalt|T6|o|19.272|5.801
Delle|L9|l
Delphon|K18|o
Delrakkin|K21|o|10.484|20.255
Deltooine|S3|o
Deminol|L17|m
Demophon|M10|c
Demos|N16|m
Denab|M19|o
Denarii Station|P6|o
Deneba|Q13|m
Denebia|L18|m
Denevar|K9|c
Dennaskar|R15|m
Dennogra|S8|o|18.756|7.099
Denon|N13|i|13.275|12.167
Denova|N7|o
Dentaal|K13|c
Derellium|S6|o
Derra|N15|e|13.047|14.195
Desevro|S6|o|18.191|5.017
Despayre|L5|o
Devaron|M13|l|12.202|12.73
Devon|L5|o
Deysum|Q10|m|16.298|9.585
Diamal|L13|c
Dica|P11|e
Dilbana|U12|o
Dilonexa|U8|o
Din Pulsar|H16|o
Dioll|L17|m
Dirha|S9|h
Divora|O9|i
Diyu|S12|h
Djurmo|M7|m
Dohlban|R13|m
Dohu|K7|m
Doldrums|L9|l
Doldur|P15|m
Dolis|J3|o
Dolla|L18|o|11.248|17.436
Donadus|J13|i
Doniphon|Q4|o
Donovia|O9|e
Doreen|L18|m
Dorin|J8|e|9.581|7.074
Dorlo|L19|o
Dornea|U7|o
Dorvalla|M18|o
Dosuun|H20|w|7.316|19.199
Douglas|U8|o
Dra|R4|o
Drackmar|O6|o
Dractu|Q13|m
Dramassia|L18|m
Draria|M7|e
Draukyze|R6|o
Dravian Station|N18|o
Drearia|L8|i|11.791|7.576
Dreena|O9|i
Dremulae|M10|d
Dressel|Q13|m|16.791|12.771
Drexel|Q18|o|16.351|17.512
Droecil|M15|e
Drog|R4|o
Drogheda|Q11|m
Dromund Kaas|R5|o|17.348|4.167
Drongar|T5|w|19.452|4.855
Droxu|T11|o
Drualkiin|T10|o
Druckenwell|P15|m|15.37|14.339
Du Hutta|S11|h
Dubrava|T13|o|19.907|12.218
Dubrillion|K3|o|10.665|2.761
Duinarbulon|S6|o
Dulathia|P8|m
Dulin|K14|i
Dulvoyinn|K12|d
Durace|H6|u
Durgen's Star|P6|o
Durkteel|Q10|m
Duro|M11|c
Duroon|S4|o
Eadu|U10|o|20.091|9.444
Eamus|L13|c
Ebaq|M11|d
Ebra|L6|m
Echnos|L17|m
Eclipse|L11|d
Ediorung|O9|i
Edusa|O5|o|14.626|4.172
Eiattu|L17|m|11.885|16.54
Eibon|S6|o
Ejolus|M8|i
Ekibo|R3|w
Elamposnia|Q5|o
Elbara|J17|m
Elgit|T10|h
Eliad|M20|o
Elom|R5|o|17.311|4.784
Elrood|M20|o|12.562|19.051
Elshandruu Pica|O18|o
Emberlene|P12|e
Emmer|S5|o
Empress Teta|L10|d|11.018|9.523
Enarc|O17|m|14.404|16.161
Endex|J5|o
Endor|H16|o|7.566|15.829
Endor Gate|H16|o
Endoraan|K4|o
Endregaad|S5|o
Enisca|M13|l
Entralla|K4|o|10.078|3.792
Entuur|L6|m
Eol Sha|P3|o
Epica|L15|e
Equanus|K3|o
Er'Kit|M6|o|12.748|5.677
Erai|P11|e
Eredenn|T6|o
Ereesus|N4|o
Eriadu|M18|o|12.552|17.294
Eridicon|T6|o
Erilnar|T8|o
Ertegas|K18|o
Erysthes|S4|o
Esfandia|I6|w|8.196|5.491
Eshan|N8|i
Esseles|L9|c
Ession|S4|o
Etti|S4|o
Euceron|Q7|m
Excarga|T16|o|19.326|15.582
Exegol|F7|u|5.02|6.631
Exodeen|M12|l|12.984|11.081
Fabrin|O12|e
Fadden|N11|i
Faldos|K20|o
Falko|U8|o
Falleen|P15|m|15.764|14.547
Far Indosa|P6|o
Far Pando|S13|h
Farana|S3|w|18.526|2.743
Farnica|O9|i
Faro|N10|l
Farquar|Q11|m
Farrfin|K9|c
Farstine|P17|m|15.081|16.083
Farstone|K18|m
Febrini|O9|i
Fedalle|M10|c|12.394|9.545
Fedje|L5|o
Feena|Q5|o
Feenix|K17|m
Feldwes|Q6|o
Felucia|R6|o|17.798|5.202
Fengrine|L18|m
Fennesa|K14|i
Ferro|Q4|o
Fest|L5|o
Feswe Corridor|P5|o
Feswe Minor|P5|o
Feswe Prime|P5|o
Fether|S3|o
Fibuli|S3|o
Filordis|N8|i|13.384|7.532
Firrerre|H16|o|7.384|15.553
Florn|T5|o|19.112|4.601
Florrum|R5|o|17.601|4.603
Fodro|K4|o
Foerost|L10|c
Foless|M13|l|12.101|12.819
Fondor|L13|l|11.248|12.698
Formos|T10|o|19.933|9.255
Fornax|J7|m|9.994|6.369
Forsen|K5|o
Foundry|N10|l
Frego|L13|c
Fresia|K10|c
Froswythe|M13|l
Fwatna|K20|o
Fwillsving|T10|o
G'wenee|N6|o|13.494|5.692
Gabredor|K4|o
Gacerian|N15|e
Gala|Q7|o
Galand|K10|c
Galantos|K10|c
Galidraan|R6|o
Gallinore|O9|i
Galvoni|K9|c
Gama|L12|c
Gamor|O14|e|14.499|13.414
Gamorr|T14|o|19.44|13.31
Ganath|R12|h
Gand|T8|o|19.721|7.226
Gandeal|M12|c
Gandolo|M5|o
Gannaria|H15|o|7.123|14.558
Ganthel|L9|c
Garel|U7|o
Gargon|O7|o
Garnib|L18|o
Garos|P7|m|15.471|6.563
Garqi|K5|o|10.605|4.542
Gaulus|S17|o
Gaurick|S4|o
Gavryn|Q8|m
Gbu|T6|o
Gedi|R16|o
Gelda|J4|o
Gelviddis Cluster|N9|i
Genassa|M7|m|12.117|6.043
Gendrah-Narvin|N13|i
Generis|L5|o|11.858|4.492
Genian|P10|m
Genon|N13|i
Geonosis|R16|o|17.44|15.72
Geris|O7|m
Geroon|I8|m
Gerrard|K12|c
Gerrenthum|K18|o|10.095|17.402
Gestrex|T9|o
Gholondreine|K15|e
Ghorman|L13|l|11.28|12.979
Gibbela|L5|o
Gigor|R4|o
Giju|L13|l|11.03|12.55
Gilatter|I7|m
Gizer|P8|e|15.058|7.851
Glade|P5|o
Glee Anselm|J7|m|9.193|6.61
Glithnos|M10|c
Glom Tho|I8|e
Glottal|U11|o
Golden Nyss|L8|e
Gonmore|K6|m
Goorla|M11|c
Gorno|R17|o
Goroth|R16|m
Gorse|O10|i
Gorsh|O3|w
Gos Hutta|S11|h
Grakouine|R15|m
Grandine|M9|l
Gravan Seven|O8|i
Gravlex Med|L4|o|11.679|3.392
Gree|L2|o|11.053|1.911
Grizmallt|L9|c
Gromas|Q7|m|16.444|6.291
Groth|S11|h
Guiteica|J4|w
Gulma|P3|w
Gulvitch|Q6|o
Gwori|K4|o
Gyndine|O12|e|14.127|11.238
H'ratth|N10|i
Habassa|Q16|m
Had Abbadon|L10|d
Hakassi|M11|d
Halm|J16|m
Halmad|N6|o|13.891|5.665
Handooine|S7|o
Hapes|O9|i|14.504|8.465
Har Binande|J16|e
Harloen|O6|o
Harrin|L15|i|11.814|14.022
Harterra|O9|i
Haruun Kal|M17|m|12.79|16.075
Haseria|P15|m
Hast|U6|w
Haverling|K5|o
Havricus|N12|l
Heffrin|R17|o
Helska|L2|o|11.499|1.693
Hemei|M12|c
Hensara|N11|l
Heptalia|M14|i
Herdessa|Q16|m|16.394|15.381
Herzob|N12|l
Hestria|L18|m
Hethar|L5|o
Hewett|M6|m
High Chunah|K18|o
Hiit|S3|o
Hijado|O6|o
Hijarna|M8|i
Hijo|J8|e
Hillindor|M13|i
Hilo|O13|e
Hinakuu|U6|o
Hirsi|J17|m
Hishyim|S15|o
Hjaff|J13|l
Hok|M9|l|12.764|8.621
Holess|R14|m
Hollastin|S12|h|18.587|11.699
Honoghr|T10|o|19.476|9.298
Horuz|L5|o|11.709|4.302
Hosko|S11|h
Hosnian Prime|M12|c
Hosrel|U8|o
Hoth|K18|o|10.051|17.588
Houche|H16|o
Hovan|L18|m
Hoylin|P13|m
Huk|J4|w
Huldamun|R17|o
Hull's Star|S3|w
Huloon|S11|h
Humbarine|M10|c|12.881|10.001
Hutlar|L18|m
Hyabb|K9|c
Hynah|O5|o
Hypori|S16|o|18.239|15.453
Iast|J17|m
Ibanjji|N4|o
Ichtor|K16|m
Iego|T7|o|19.26|6.5
Ifmix|M9|l
Iktotchon|O14|e|14.187|13.096
Iliabath|R4|o
Illarreen|T16|o
Illodia|K13|c
Illoud|O9|e
Ilos|R10|h
Ilos Minor|R10|h
Ilum|G7|u|6.868|6.548
Imdaar|J6|o|9.673|5.406
Immalia|K8|e
Imynusoph|J21|o|9.943|20.244
Indellian|K18|o
Indobok|P15|m
Indu San|Q7|o
Indupar|M17|m|12.42|16.296
Ingo|R8|m
Inysh|J12|c
Iol|I10|u
Ione|K18|o
Iope|L10|d
Iotra|S8|o
Iphigin|L13|c
Iridium|L5|o
Iridonia|J7|m|9.842|6.068
Irith|S11|h
Isde Naha|K18|o|10.172|17.906
Iseno|N13|i|13.199|12.08
Ishanna|O12|e
Isiring|L5|o
Isis|K18|o
Iskalon|R16|m|17.352|15.279
Ison|K18|o
Issagra|S4|o
Issor|R17|o
Itani|N14|i
Ithor|M6|m|12.104|5.787
Ithull|O10|i
Ixtlar|L10|c|11.369|9.043
J't'p'tan|K10|c
Jabiim|S7|o|18.548|6.727
Jaciprus|M11|c
Jaemus|K4|o|10.138|3.126
Jagomir|Q5|o
Jaguada|R5|o
Jakku|I13|i|8.243|12.17
Jalarren|L18|m
Jaminere|S6|o
Jamiron|F8|u
Janara|L14|i
Jandur|J14|i
JanFathal|K6|o
Janodral Mizar|S5|o
Jarnollen|L7|m
Jatir|L9|l
Javin|K18|o|10.174|17.117
Jazbina|M8|e|12.525|7.038
Jedha|H10|m|7.639|9.071
Jelucan|Q4|o
Jendorn|O8|e
Jerne|N4|o
Jerrilek|L10|d
Jerrist|S4|o
Jestan|M7|e
Jeyell|Q8|m
Jilrua|R12|h
Jiroch|K17|m|10.267|16.808
Jodaka|O9|i
Joiol|M8|i
Jomark|R7|o|17.707|6.364
Joodrudda|S4|o
Jovan|P6|o
Jovaria|O9|i
Jubilar|T7|o
Junction|O5|o|14.831|4.94
Junkfort Station|T8|o|19.055|7.37
Jurzan|M15|e
Juvex|L18|m
K'ath|L18|m
k'Farri|O9|i
K'taktaxka|J14|i
Kaal|K17|m|10.264|16.425
Kabal|N18|o|13.334|17.519
Kabray|P15|m
Kadavo|S4|w
Kafane|S9|h
Kail|R3|o
Kailor|L10|c
Kal'Shebbol|M21|o|12.655|20.276
Kalaan|J7|m
Kalarba|P15|m|15.037|14.171
Kalee|J4|w|9.358|3.34
Kalevala|O7|o
Kalgo|L18|m
Kaliida Shoals|O17|m
Kalinda|O16|m|14.236|15.222
Kalishik|Q6|o
Kalist|K12|d|10.86|11.025
Kalki Nebula|L5|o
Kalkovak|S8|m
Kalla|S4|o
Kalsunor|R5|o
Kamar|S3|o
Kamdon|U7|o
Kamino|S15|o|18.099|14.309
Kamur|L18|m
Kanaver|S5|o
Kaon|S6|o
Karazak|P19|o|15.7|18.686
Kardura|L17|m
Karfeddion|L18|m|11.38|17.058
Karideph|M20|o|12.619|19.7
Karlinus|O16|m
Karra|J19|o
Karsten's World|Q6|o
Karvoss|M12|c
Kashyyyk|P9|m|15.722|8.886
Kassido|L17|m
Katarr|O8|m
Kath|M17|m
Kattada|M10|l|12.908|9.252
Kayri|I15|e
Kedorzha|L18|m
Keeara Major|K10|d
Kegan|T9|o
Keitum|J6|m|9.36|5.809
Kelada|M13|l|12.208|12.536
Keldooine|R10|h
Kelrodo-Ai|L18|o
Kemal Station|R16|o
Kerkoidia|N15|e|13.841|14.941
Kesh|U10|w
Keskin|J18|o
Kesmere|L4|o
Kesmere Minor|L4|o
Kessel|T10|o|19.36|9.1
Ket|O9|i
Ketal|L14|i
Ketaris|L5|o|11.967|4.92
Khar Delba|R5|o
Khomm|L12|d|11.122|11.551
Khubeaie|R17|o
Kidiet Olgo|L9|c
Kidriff|M8|e
Kiffu|L14|i|11.277|13.314
Kijimi|R8|m|17.487|7.304
Kile|S7|o
Kimm Aurek|L18|m
Kimm Besh|L18|m
Kimm Cresh|L18|m
Kinooine|J21|w|9.07|20.444
Kinoss|E8|u
Kinyen|L15|e|11.105|14.941
Kir|S3|o
Kira|N15|e|13.522|14.993
Kirdo|N19|o|13.655|18.402
Kiribi|L9|l
Kiros|L8|e
Kirtania|P4|o
Kirtarkin|K18|o
Kitel Phard|J12|c
Kiva|O7|m
Klasse Ephemora|F9|u
Klatooine|S9|h|18.74|8.039
Kleeva|R11|h
Kli'aar|P5|o
Kloper|N9|i
Kluistar|M8|l
Knolstee|R3|o
Knores|L17|m
Koba|J16|m
Kobaria|M12|c
Koda Station|I18|o|8.207|17.1
Kodai|R6|o
Koensayr|N12|l
Koiogra|R16|o
Kokash|J10|c
Kol Huro|N4|o
Kolanda Station|S14|o
Komnor|S8|o
Koori IV|K16|m|10.396|15.877
Kooriva|M14|i|12.581|13.246
Kor Anjiliac|S11|h
Kor Besadii|S10|h
Kor Desilijic|S11|h
Kor Gejalli|S11|h
Kor Hestilic|S10|h
Kor Hunamma|S11|h
Kor Jiramma|S11|h
Kor Nasirii|S10|h
Kor Nijiladii|S10|h
Kor Oktanivii|S11|h
Kor Trinivii|S11|h
Kor Usilic|S11|h
Kor Utoradii|S11|h
Kor Vosadii|S10|h
Korbin|J14|i
Korda Six|O8|i
Korev VII|N9|i
Korfo|M9|c
Korphir|Q6|o
Korriban|R5|o|17.16|4.35
Korriz|R4|o
Korvaii|L7|m
Kothlis|R14|m|17.239|13.59
Kowak|S16|o|18.913|15.023
Krann|O15|e
Krant|R14|m
Krayiss|R4|o
Kril'Dor|I7|m
Krinemonen|U6|o
Kriselist|K16|m|10.374|15.982
Kroctar|N7|i
Kromus|P7|m
Krylon|P5|o
Ktil|N9|i|13.856|8.125
Kuar|K10|d
Kuat|M10|c|12.841|9.6
Kubindi|T9|o|19.686|8.729
Kumru|K18|o
Kuna's Eye|H16|o
Kuna's Fist|H16|o
Kuna's Horn|H16|o
Kuna's Tail|H16|o
Kuna's Tooth|H16|o
Kushibah|P5|o
Kwenn|R10|m|17.517|9.831
Kwevron|K4|o
Kwookrrr|Q9|m
Laakteen Depot|L13|l
Ladarra|P5|o
Laertos|L14|i
Lafra|R4|o
Lah'mu|L4|o|11.19|3.04
Lahag Erli|J15|e
Lahsbane|R15|m|17.363|14.485
Lalmy'ash|O9|i
Lamaredd|S18|w
Langoona|S10|h
Lankashiir|N11|l
Lannik|R13|m|17.102|12.306
Lansono|L12|c
Lant|S8|o
Lanteeb|I17|o
Lanthe|M16|m
Lantillies|P8|m|15.305|7.782
Las Lagon|M13|i
Lasan|P20|w|15.43|19.287
Lavisar|M7|m
Lazerian|N15|e
Lekua|T8|o
Lelmra|P14|m
Lemmi|O9|i
Lenico IV|L6|o
Lequabis|I14|e
Leria Kerlsil|M10|c
Leritor|Q15|m|16.779|14.339
Lettow|M11|c
Levian|N8|i
Lexrul|Q10|m
Lialic|K12|d
Lianna|S6|o|18.041|5.294
Linuri|P15|m
Lipsec|I18|o|8.238|17.66
Lirra|U12|o
Listehol|Q4|o|16.349|3.09
Little Capella|Q6|o
Little Kessel|T10|o
Little Talhovi|K18|m
Livien|S5|o
Llanic|Q16|o
Llon Nebulae|K15|e
Lo'Uran|R3|o
Loedorvia|K12|c
Lohopa|M15|e
Lok|Q17|o
Lola Sayu|R6|o
Lolnar|M11|c
Lonnaw|K6|m
Loovria|L18|m
Lorahns|P14|m|15.519|13.252
Loretto|M11|c
Loronar|M12|l|12.839|11.481
Lorrd|N4|o|13.742|3.56
Lorta|J17|m|9.938|16.779
Lothal|U7|o|20.344|6.138
Lotho Minor|I17|o
Lovola|O9|i
Low'n|Q8|m
Lowick|U9|o
Lucazec|Q6|o|16.636|5.714
Lujo|L12|c
Lur|R4|o
Lutrillia|J18|o|9.905|17.441
Lwhekk|C16|u|2.845|15.349
Lyran|S15|o
Lythos|S3|o
M'haeli|N15|e|13.156|14.779
M'Hanna|T11|h
Ma'ar Shaddam|N20|o
Maires|O9|i
Majoor|N15|e
Makeb|Q13|m
Makem Te|S5|o|18.493|4.526
Malachor|S4|o|18.198|3.759
Malador|L17|m
Malagarr|V8|w|21.045|7.38
Malastare|N16|m|13.081|15.836
Maldra|U8|o
Malestrom Nebula|K5|o
Mall'ordian|R3|o
Malrev IV|P6|o
Maltha Obex|O3|o|14.516|2.881
Mamendin|K9|c
Manaan|O11|i|14.175|10.443
Manda|R15|m|17.816|14.044
Mandalore & Concordia|O7|o|14.63|6.282
Mandell|R14|m
Manforgon|L17|m
Mannova|Q5|o
Manpha|K20|o|10.2|19.145
Manress|N9|i
Mantan|U6|o
Mantessa|M8|i
Mantooine|L5|o
Manwess|N9|l
Maridun|Q6|o|16.124|5.444
Markbee's Star|L5|o
Marmoth|K4|o
Marquarra|J5|w
Marrovia|P5|o
Maryo|S4|o
Marzoon|I16|m
Masterra|Q14|m
Mataou|K18|o
Matra|S4|o
Mattri|O10|i
Mawan|M11|c
Maya Kovel|H16|o
Mayvitch|L8|e
Meastrinnar|K8|i
Mechis III|L14|i|11.925|13.664
Media|S4|o
Medth|M17|m
Mek va Uil|O13|e
Melnea's World|R16|o
Mendicat|I8|e
Mephout|H20|w|7.313|19.612
Merakai|K9|c
Merren|O14|e
Merson|O10|i
Meryx Minor|O19|o|14.653|18.577
Messert|Q10|m
Metalorn|R8|m|17.097|7.229
Metellos|K9|c
Mev|K18|o
Mexeluine|K18|o
Mijos|K18|o
Mika|R17|o
Milagro|O14|e|14.599|13.51
Milarian|R16|m
Millinar|O9|i
Milvayne|L8|i
Mimban|O12|e|14.722|11.032
Minashee|K5|o
Mindabaal|J13|i
Mindor|M8|i|12.338|7.542
Minntooine|T6|o
Mirial|Q4|o|16.439|3.354
Miztoc|K17|m
Modus|O9|i
Mogoshyn|P5|o
Mokk IX|N10|i
Molavar|S15|o|18.32|14.585
Moltok|L5|o|11.069|4.419
Momansi|O15|e
Mon Calamari|U6|o|20.067|5.702
Mon Gazza|Q16|m|16.159|15.145
Monastery|Q14|m|16.101|13.965
Mondress|J7|e
Monhudle|K5|o
Monor|P15|m
Montitia|J15|e
Moonus|R14|m|17.198|13.063
Moorja|L15|i
Moralan|T10|h
Mordagon|P12|e
Morellia|S3|w
Morishim|K5|o
Mortis|K2|w|10.436|1.669
Mossak|R6|o
Motexx|M13|l
Mrlsst|L13|l
Msst|P7|m
Mugaar|K18|m
Mulatan|S10|h
Mullan|T6|o
Munto Codru|T6|o|19.95|5.35
Murgo|I7|m
Murk|H16|o
Murkhana|S6|o|18.323|5.731
Mussubir|L17|m
Mustafar|L19|o|11.175|18.847
Muunilinst|K4|o|10.192|3.5
Muzara|K8|e
Mygeeto|K5|o|10.488|4.063
Myomar|J7|e
Myrkr|N7|i|13.682|6.712
Mytaranor|P10|m
Mytus|S3|w|18.332|2.316
N'Zoth|K10|c|10.042|9.581
Naalol|L17|m
Naboo|O17|m|14.338|16.074
Nadiem|U11|o
Najarka|J19|o
Najiba|R17|o
Nal Hutta & Nar Shaddaa|S12|h|18.03|11.06
Nam Chorios|R6|o|17.359|5.957
Nam'ta|L5|o
Namadii|I6|m|8.921|5.86
Nantama|L17|m
Nanth'ri|Q12|m|16.289|11.076
Nantuker|O9|i
Naos|S18|w|18.699|17.095
Naporar|F8|u
Nar Bo Sholla|R10|h
Nar Chunna|S10|h
Nar Haaska|T11|h|19.804|10.492
Nar Kaaga|S13|h|18.043|12.31
Nar Kreeta|S10|h
Nara|L9|l
Nars|L17|m
Natalon|K16|e
Nathema|S4|o
Nazzri|P9|e|15.273|8.302
Near Indosa|P6|o
Near Pando|S14|h
Nedij|Q19|o
Needan|I20|w
Neelanon|L17|m
Neelgaimon|Q3|o
Neimoidia|M10|l|12.883|9.6
Nelvaan|Q16|o|16.849|15.991
Nentan|K7|m
Nepoy|L17|m
Neshtab|K8|i
Nessem|M8|e
New Alderaan|T6|o
New Apsolon|P10|m|15.574|9.408
New Ator|R16|o
New Bakstre|K5|o
New Balosar|K16|e
New Cov|P14|m|15.038|13.961
New Cylimba|L17|m
New Heurkea|U6|o
New Holstice|R7|m
New Plympto|M11|c
Nexus Ortai|Q14|m|16.475|13.545
Nez Peron|O5|o|14.452|4.86
Nfolgai|R4|o
Nicht Ka|R5|o
Nierport|L8|l
Nigel|N16|m
Nim Drovis|R7|o
Nimat|T8|o
Nimban|S10|h|18.228|9.337
Nimia|S9|h
Ninn|R3|o
Ninzan|P17|m
Nirauan|I5|w|8.801|4.964
Nivek|O14|e
Nixor|Q12|m|16.298|11.406
Nizon|R7|o
Nkllon|L16|e|11.58|15.15
Noe'ha'on|K16|e|10.17|15.23
Nooli|Q13|m
Noonar|M6|o
Noquivzor|K9|l
Norah|L14|i
Noris|F8|u
Norkronia|K10|c
Norval|T9|o
Nothoiin|K18|o
Nouane|N8|i|13.031|7.067
Novi|O9|i
Nubia|M11|c
Null|N7|m|13.25|6.315
Nuralee|N16|m
Nuswatta|S6|o
Nuvar|N17|m
Nyny|T7|o
Nyriaan|N7|m
O'reen|H13|u
Obana|R16|o
Obredaan|K6|m
Obroa-skai|N8|i|13.913|7.254
Ocsin|S3|o
Odacer-Faustin|Q5|o
Odik|K11|d
Odryn|N7|o
Ogem|L17|m|11.078|16.724
OHS1782-03|T7|o
OHS2132-04|T7|o
OHS3842-03|T7|o
OHS4140-02|T7|o
Ojom|M11|d|12.075|10.636
Old Mankoo|N17|m
Omar|K13|l
Omonoth|M8|i
Ompersan|K5|o
Omwat|N18|o|13.272|17.036
Onderon & Dxun|O9|i|14.71|8.82
Ool|E8|u
Ooo-temiuk|R16|o
Oovo|S8|o
Ophideraan|K13|l
Opiteihr|M16|m
Orax|L20|o
Ord Adinorr|R7|o
Ord Antalaha|L8|l
Ord Biniir|L5|o|11.008|4.338
Ord Canfre|K5|o
Ord Cantrell|K6|o|10.848|5.253
Ord Cestus|O6|o|14.286|5.095
Ord Grovner|O18|o
Ord Ibanna|M17|o
Ord Lithone|L8|i
Ord Mantell|L7|m|11.045|6.452
Ord Mirit|K9|l
Ord Pardron|R15|m|17.514|15
Ord Radama|Q5|o|16.032|4.094
Ord Sedra|K4|o
Ord Sigatt|N6|o
Ord Tessebok|K6|m
Ord Thoden|J4|o
Ord Tiddell|Q7|m
Ord Trasi|L4|o|11.148|3.891
Ord Varee|J7|m
Ord Vaug|L15|e
Ord Vaxal|N13|i
Ordo|O7|o
Orelon|O9|i
Oricon|P3|o
Orinda|K6|m|10.735|5.51
Orleon|Q8|m
Orn Kios|K18|o
Ornfra|F8|u
Orondia|S11|h
Orron|S4|o
Orto Plutonia|P19|o
Orvax|R17|o|17.016|16.447
Oseon|T8|o|19.601|7.495
Oslumpex|S4|o
Osmani|L18|m
Ossel|L18|o
Ossiathora|L17|m
Osssorck Nebulae|J12|c
Ossus|R6|o|17.987|5.819
Ota|Q10|m
Ottabesk|M11|d
Outland Transit|T12|h
Ovise|H16|o
Oyokal|E8|u
Ozu|K18|o
Pa Tho|K14|i
Pakuuni|T6|o|19.512|5.141
Palanhi|K9|l|10.332|8.025
Palawa|L10|c
Pallaxides|N7|o
Pammant|U6|o
Pamorjal|N14|e
Panatha|H16|o
Pantolomin|K9|c|10.624|8.559
Pantora|P19|o
Paonid|O8|i
Paqualis III|L8|i|11.957|7.346
Paqwepor Major|P15|m|15.501|14.552
Parada|L17|m
Paramatan|L17|m
Parcelus Minor|O12|e
Parkis|M10|l
Parshoone|J4|w
Parthovian Cluster|T4|w
Pasaana|O12|e|14.998|11.99
Pasmin|S6|o
Patitite Pattuna|L7|m
Paulking|U8|o
Pavo Prime|N10|i
Pax|N16|e|13.202|15.211
Peg Shar|R8|m
Pencael|M12|l
Pendari|K16|e
Pengalan|O8|i|14.323|7.668
Per Lupelo|L8|i
Peragus II|Q4|o|16.8|3.07
Pergitor|M20|o
Perin|S3|o
Perithal VI|N13|i
Perma|M11|c
Pesfavri|G8|u
Pesmenben|Q11|m
Petabys Station|J16|m
Phaeda|L6|o|11.553|5.335
Phaegon_III|N17|o
Phaseera|P8|m
Phateem|N8|i
Phelope|O9|i
Phindar|P6|o|15.219|5.986
Pho Ph'eah|P5|o|15.304|4.249
Phu|J13|l|9.928|12.742
Pieldi|L18|m
Pii|R16|o
Pinperu|U6|o
Pirin|O8|e
Piroket|R16|o
Pirralor|L18|m
Pitrolea|L14|i
Pizilis|P10|m
Pleida|M6|o
Plesstil|L3|o
Plexis|L13|c
Ploo|N7|e|13.345|6.65
Plooma|L3|o|11.414|2.46
Pluthan|U8|w
Poderis|M8|i
Polis Massa|K20|o|10.687|19.732
Pollillus|J10|c
Polmanar|K18|o
Poln System|J5|o
Polus|M6|o
Pondut Station|S4|o
Porchello|J17|m
Port Evokk|L18|m
Porus Vida|O9|i
Poseidenna|U7|o
Povanaria|P6|o
Poviduze|J14|e
Poytta|T12|h
Praadost|P4|o
Praesitlyn|M19|o
Prakith|K10|d|10.553|9.89
Prazhi|O12|e
Prefsbelt|K5|o
Presbalin|P6|o
Presteen|L17|m
Pria|M10|c
Primus Goluud|L10|d
Prishella|T10|o
Pusat Station|R8|m
Pybus|S11|h
Pygorix|Q6|o
Pypin|R3|w
Pzob|T15|o|19.721|14.859
Q'mara|L18|m
Qat Chrystac|L16|e|11.923|15.561
Qiilura|L7|m
Qina|H16|o
Qonto|J3|w
Quaensan Prime|J17|m
Quamar|K17|m
Quarzite|M13|i
Quas Killam|P10|e
Quelii|O6|o
Quell|Q6|o
Quellor|N12|l|13.346|11.096
Quermia|S5|o|18.613|4.373
Ques|S8|h
Quesaya|L15|e
Quesh|S10|h
Questal|J12|c
Queyta|M19|o|12.793|18.279
Quintas|J19|o
R-Duba|T15|o
R'alla|S3|o
Radnor|Q16|m|16.54|15.54
Rafa|T8|o
Ragith|N15|e
Ragna|Q16|m
Rago|I7|m|8.43|6.461
Ragoon|K9|c
Rainboh|O9|i
Rainos CLuster|L15|e
Raithal|M9|l
Rakata Prime|G11|u|6.395|10.858
Rakhuuun|P9|m
Ralltiir|L9|c
Ramordia|N15|e
Rampa|S4|o
Rampa Minor|U12|o
Randon|Q10|m|16.26|9.351
Rannon|T17|o
Ranroon|R5|o
Rasterous|O10|i
Rattatak|H16|o|7.296|15.089
Raxus|S5|o|18.69|4.89
Raxxa|M10|c
Raydonia|O6|o
Rbollea|O9|i
Rearqu Cluster|P8|m
Reboam|O9|i
Recopia|M11|c
Red Nebula|G21|w|6.895|20.349
Reecee|J8|i|10.051|8.03
Refnar|T6|o
Reginard|T6|o
Rehemsa|M11|c
Relatta|N8|i
Relephon|O9|i
Reltooine|R3|o
Renatasia|U8|o|20.089|7.763
Rendili|M11|c|12.634|10.408
Renillis|L14|i
Rentor|F8|u
Resht|N10|l
Resti Kel|L18|m
Retep|Q16|m
Rettna|Q11|m
Reuss|P18|o|15.65|17.465
Revyia|L2|o
Reytha|O12|e
Rhamalai|I19|o|8.385|18.562
Rhelg|R5|o
Rhen Var|R6|o
Rhigar|E9|u
Rhinnal|L9|c
Rhommamool|N13|e|13.792|12.631
Riflor|J16|m|9.166|15.981
Riileb|T12|h|19.314|11.514
Rimcee Station|J3|o
Rindao|L17|m
Ring of Kafrene|J15|e|9.596|14.155
Ringneldia|T8|o
Ringo Vinda|R7|m
Rinn|U12|o
Rintonne|P16|m|15.551|15.373
Rishi|S15|o|18.173|14.209
Rnda|T10|o
Roche|Q8|m|16.288|7.448
Rodia|Q16|o|16.969|15.65
Roldalna|N16|m
Romin|Q8|m
Rondai|J8|i
Ronyards|N13|i
Roon|S15|o|18.038|14.835
Roona|L15|e
Ropagi|N16|e
Roqoo Depot|O9|i
Rorak|S12|h
Rorgam|P10|m
Rothana|T15|o|19.578|14.56
Roundtree|M14|i
Roxuli|I8|e|8.724|7.402
Rrulinn|K17|m
Ruan|K10|c
Rudrig|S6|o
Rugosa|O17|o|14.721|16.571
Ruisto|U6|o
Rulaar|L17|m
Runaway Prince|R11|h
Rustibar|J7|m
Rutan|L20|o|11.105|19.159
Ruul|M10|c
Ruuria|Q3|o|16.795|2.927
Ruusan|P11|m|15.907|10.012
Rydonni Prime|M11|c
Ryloon|J5|o
Ryloth|R17|o|17.708|16.622
Ryndellia|O17|m
Rynmar|O9|i
Ryoone|I17|o|8.646|16.955
Ryvellia|O14|e
Saclas|S4|o
Sacorria|M11|c
Saffalore|S4|o
Sagar|N13|i
Saijo|K20|o|10.019|19.545
Saila Na|K18|o
Saki|S11|o|18.722|10.289
Sakidopa|S11|h
Sakiduba|S11|h
Sakifwanna|T11|h
Sakiya|S11|h
Saleucami|S8|o|18.327|7.32
Salient|S3|o
Salin|N5|o
Salliche|K10|c
Salvara|Q8|m
Samaria|M11|c
Sanbra|O17|o
Sanctuary|U7|o
Sanjin|M13|l
Sanrafsix|N17|o|13.228|16.43
Sanyassa|H16|o
Sanza|P14|m
Saqqar|T11|h
Sarapin|M10|c|12.598|9.906
Sargon|O9|i
Sarka|Q8|m|16.876|7.494
Sarko|O12|e
Sarrish|K16|e
Sarvchi|F9|u
Savareen|Q16|o|16.916|15.883
Scardia|P12|e
Scarif|S15|o|18.395|14.442
Schesa|F8|u
Scillal|T8|o
Scipio|K5|o
Sedesia|O16|m
Sedratis|M11|c
Seelos|Q4|o|16.086|3.546
Selab|O9|i
Selenius|L17|m
Seline|M3|o
Selitan|P6|o
Selsor|O14|e
Seltos|N16|m
Selvaris|I9|i
Sembla|S5|o|18.16|4.64
Senex|L17|m
Sennex|O9|i
Seoul|H20|w|7.087|19.763
Sepan|P13|e
Serat|L18|m
Serenno|P5|o|15.083|4.373
Sermeria|O8|e
Sernpidal|L3|o|11.699|2.073
Serroco|N7|e
Sestria|M13|c
Sev Tok|Q11|m
Sevarcos|N19|o|13.289|18.176
Seyugi|M11|c
Shadda-Bi Boran|O18|o|14.233|17.06
Shador|Q13|m
Shalam|M7|i
Sharb|F8|u
Sharlissia|N18|o|13.851|17.176
Shasfath|J14|i
Shaum Hii|N5|o|13.174|4.448
Shawken|L9|c
Shaylin|T6|o
Shedu Maad|O9|i
Shelkonwa|M9|l
Shibric|N14|i
Shiffrin|T15|o
Shihon|E8|u
Shili|L8|e|11.699|7.108
Shimia|R17|o|17.429|16.571
Shinbone|T17|o
Shiva|L21|w
Shola|U14|o|20.187|13.21
Shoon|L18|m
Shuldene|J18|o
Shulstine|M9|l
Shulxi|L12|c
Shumavar|L19|o|11.893|18.232
Shumogi|M12|c
Shusugaunt|L4|o
Shuxl|K18|o
Sif-Uwana|K8|l
Sika|O15|e
Sikurd|Q4|o
Sil'Lume|K19|o
Silken|O20|w
Simoom|L18|m
Simpla|P5|o
Sinsang|L4|o
Sinta|Q11|m|16.556|10.839
Sinton|I7|m
Sionia|S10|h
Sirpar|R17|o
Siskeen|R17|o|17.95|16.03
Sivoria|O9|i
Skako|L9|c|11.761|8.898
Skartis|L17|m
Skeebo|U8|o
Skor|M20|o
Skorrupon|N7|m
Skustell Cluster|N19|o
Skye|H19|o|7.773|18.921
Skynara|P19|o|15.848|18.307
Sleheyron|S10|h|18.694|9.23
Sluis Van|M19|o|12.603|18.173
Smarteel|U14|w
Smuggler's Run|S18|o|18.289|17.02
Sneeve|Q10|m|16.587|9.092
Sochi|M9|i
Socorro|Q17|o|16.15|16.67
Solibus|K15|e
Somov Rit|R15|m
Sorjus|R7|o
Sorrus|O5|o
Soullex|P3|o
Soun|J8|e
Spefik|L5|o
Spice Terminus|P18|o|15.371|17.901
Spintir|Q6|o
Spira|L10|c
Spirador|Q14|m
Spirana|N13|i|13.565|12.439
Sposia|F8|u
Sriluur|S8|o|18.727|7.864
Stalsinek|O9|i
StarForge Nebula|M17|m
Starswarm Cluster|L10|d
Stassia|K10|c
Station 88|J7|m
Steelious|K13|c
Stend|P17|o
Stenos|R5|o|17.241|4.928
Stobar|M15|e
Stygeon Prime|Q7|o
Suarbi|O19|o|14.863|18.152
Subterrel|L20|o|11.128|19.949
Sukkult|L14|i
Suliana|L18|m
Sullust|M17|o|12.558|16.814
Sump|I18|o
Surcaris|O7|m
Surron|O13|e
Svivren|O19|o|14.607|18.453
Svolten|R4|o
Swellen|L20|o
Sy Myrth|S7|o|17.999|6.497
Symbia|K10|d
Syned|N17|o
Syngia|R5|o
Syvris|T13|o|19.482|12.45
T'surr|P12|e
Taanab|O8|i|14.529|7.901
Taboon|O10|i
Takodana|J16|m|9.066|15.325
Tal Nami|R9|h
Tala|N9|i
Talasea|N11|l
Talay|Q16|m
Talcene|Q8|m
Talcharaim|O9|i
Talhovi|K18|m
Taloraan|I15|e
Talravin|M10|c
Tamban|K10|c
Tammar|T8|o
Tammuz-an|T14|o|19.752|13.483
Tandankin|R6|o
Tandun|P5|o
Tangrene|O4|o|14.505|3.936
Tanjay|K9|c
Tantive|Q4|o
Tar Mordren|K16|e
Tarabba|M19|o
Taral V|U7|o
Targon|U7|w
Targonn|U7|w|20.621|6.882
Tarhassan|O11|e
Taris|N7|o|13.715|6.1
Tarmidia|O13|e
Tarnoonga|R17|o
Taroon|N20|o
Tarsa|L17|m
Tarsunt|R14|m
Tasariq|J14|i
Tashtor Seneca|J16|m
Taskeed|S7|o|18.583|6.919
Taspir III|J4|o
Tatooine|R16|o|17.44|15.732
Tauber|L14|i
Taul|J18|o
Teardrop|M9|l
Tekurr'k|L18|m
Telaris|T6|o
Telerath|N7|i
Telkur Station|O9|i
Telos|Q4|o|16.06|3.3
Telti|N10|i|13.865|9.072
Tenara|Q6|o
Tepasi|L9|c|11.891|8.822
Terephon|O9|i
Terman|S8|h
Terminus|K20|o|10.272|19.936
Terr'Skiar|P10|m
Terrijo|O12|e
Tertiary Feswe|P6|o
Tertiary Kesmere|L4|o
Teth|U12|o|20.11|11.09
Teya IV|M7|e
Teyr Vulvarch|L13|l|11.843|12.81
Thaere|O14|e
Thakwaa|I19|o|8.559|18.188
Thalassia|P4|o|15.386|3.648
Thanium|R6|o
Thape|Q15|m
The Cometwash|Q6|o
The Godsheart|T11|h
The Maw|T10|o
The Red Twins|I7|m|8.496|6.063
The Redoubt|H7|u|7.772|6.9
The Ring|K18|o
The Wheel|R7|m|17.286|6.485
Thearterra|E8|u
Thebeon|K12|c
Thermon|L17|m
Theselon|O9|i
Thesme|O5|o
Thila|Q4|o|16.249|3.683
Thisspias|O8|e|14.508|7.263
Thoadeye|M11|d
Thokos|L9|c
Thokosia|Q13|m
Tholatin|P10|m
Thomork|L12|c
ThonBoka|U8|o
Thonner|H16|o
Thoran|R14|m
Thorgeld|L9|c
Thosa|R4|o
Thracior|K12|c
Thrakia|O9|i
Thrantin|J9|l
Thule|Q5|o
Thull's Vault|K18|m
Thustra|O7|e
Thyferra|L14|i|11.657|13.423
Tibrin|L18|m
Tibro|N9|l
Tierfon|O7|e
Timora|G16|o
Tinallis|L18|m
Tinnel|M12|c|12.702|11.136
Tinoon|K18|o
Tinta|O9|i
Tion|S5|o
Tirahnn|N8|i|13.63|7.793
Tirsa|S4|o
Tisht|T11|h
Tiss'sharl|R4|o|17.175|3.031
Tlactehon|O13|e
Togominda|K18|o
Togoria|P9|m|15.73|8.274
Tokmia|K18|o
Tol Amn|R11|h
Tomo-Reth|L14|i
Toola|S5|o|18.795|4.363
Toong'l|T7|o|19.854|6.742
Toprawa|P5|o|15.089|4.572
Torn Station|P10|m
Torolis|Q13|m
Torque|P6|o
Tosste|L19|o
Tothis|S3|o
Tovarskl|J4|w
Toydaria|R11|h|17.709|10.709
Trammen|O11|e
Trammis|U8|o
Trancret|Q7|m
Trandosha|P9|m|15.68|8.89
Transel|L13|l
Tranthellix|L18|m
Trantor|M10|c
Trasse|Q8|m
Trassitan|L3|o
Tregillis|M15|e
Trellen|M11|c
Trenwyth|I16|o|8.146|15.967
Trevi|N17|m
Trevura|K14|i
Trian|R3|w|17.832|2.707
Triewahl|M7|m
Triffis|O15|m
Trigalis|P17|o|15.087|16.46
Trindello|H16|o
Trinovat|P6|o
Triton|M18|o
Trogan|R7|o|17.742|6.16
Troiken|S4|o|18.609|4.021
Troos|Q5|o
Troska|J6|o
Trunska|J13|l
Truuine|O11|i
Tshindral|M17|m
Tsoss Beacon|L11|d
Tsyk|T13|h
Tumani|O9|i
Tund|U8|o|20.55|7.55
Turkana|T6|o
Twith|K9|c
Tyed Kant|M10|c
Tyluun|L18|m
Tynna|N14|e|13.867|13.052
Tythe|Q16|o
Tython|L10|d|11.011|9.784
Tyus Cluster|N16|m
Uaua|U8|o
Uba|J6|m|9.91|5.626
Ubrikkia|Q10|m|16.953|9.649
Ukatis|L15|i
Ukio|S15|o|18.325|14.335
Ulda Frav|P11|e
Ulicia|S3|o
Ulmatra|S10|h
Ultaar|R8|m|17.457|7.506
Umbara|P10|e|15.072|9.187
Umgul|N16|m
Umthyg|K18|m
Unagin|T13|o
Uogo'cor|Q10|m|16.362|9.904
Uphrades|M8|i
Uquine|N10|l
UR-1060|H16|o
UR-2650|H16|o
UR-3741|H16|o
UR-8827|H16|o
UR-9353|H16|o
Urce|L6|m|11.734|5.906
Urdur|S4|o
Usk|T10|h
Usnia|L18|m
Usta|Q6|o
Ut|O9|i
Utapau|N19|o|13.054|18.844
Utaruun|R16|o
Utegetu Nebula|I8|m|8.097|7.116
Utrost|L9|c
Uviuy Exen|L9|l|11.549|8.112
Uyter|P9|m
Vaal|P5|o
Vaathkree|S8|o
Vaced|J7|m
Vactooine|R16|o
Vakkar|K9|l
Vaklin|M14|i
Valc|J4|o|9.407|3.834
Valgauth|P9|e
Vallusk Cluster|Q6|o
Valorsi|L17|m
Valrar|J7|m
Vandelhelm|M15|e|12.199|14.85
Vandor|P14|m|15.266|13.441
Vandyne|O5|o|14.529|4.555
Vanik|L14|i
Vanjervalis|N11|l
Vanquo|O6|o
Varadan|L18|m
Varl|S11|h|18.696|10.559
Varonat|K18|o
Varristad|S15|o
Varvrona|K3|o
Vasch|R17|o
Vasha|H16|o
Vassek|I17|o
Vaykaaris|K13|l
Vaynai|S4|o|18.452|3.767
Velabri|S18|w
Velga|L18|m
Velmor|P7|m|15.657|6.926
Velusia|L9|c
Vena|P9|e|15.008|8.42
Venaari|O8|m
Vendaxa|O14|e|14.198|13.567
Venestria|K4|o
Vengler|H17|o|7.488|16.231
Venjagga|K9|l
Ventooine|P3|o|15.748|2.787
Veragi|L3|o
Verdanth|N17|o
Vergesso|P18|o|15.366|17.009
Vergill|O9|i
Vernet|N14|e
Veroleem|I6|u
Veron|L17|m
Vestar|N20|o|13.6|19.704
Vex|H16|o
Vexta|J4|o
Vicondor|J7|m|9.755|6.924
Vindalia|L13|l
Vinsoth|N5|o|13.781|4.902
Virgillia|I18|o|8.525|17.728
Virujansi|O10|i
Vjun|Q6|o|16.46|5.864
Vladet|N11|l
Vogel|M16|m
Vohai|O18|o|14.764|17.509
Void Station|R14|m
Voktunma|M11|c
Volik|H7|u
Voltare|K8|i
Von-Alai|O8|e
Vondarc|M16|m|12.462|15.929
Vontor|S9|h
Voon|K9|c
Voorsbain|L18|m
Vor Deo|R17|o
Vorsia|N9|i
Vortex|K7|m|10.082|6.792
Vorzyd|R6|o
Voss|S6|o
Vuchelle|L5|o
Vulcar|L18|m
Vulpter|L10|d|11.581|9.492
Vulta|N7|m
Vultar|L10|c
Vuma|M10|c
Vurdon Ka|M9|i|12.689|8.058
Vuzsa|R16|o
Vykos|L5|o
Wakeelmui|L9|l
Walalla|J13|i
Walinor|M7|m
Wann Tsir|P13|e
Wayland|N7|o|13.754|6.553
Weerden|K9|c
Wetyin's Colony|Q5|o
Whelori|K13|l
Wistril|K6|o
Wobani|R8|m|17.687|7.094
Wodan|O9|i
Womrik|Q15|m
Woostri|M16|e|12.293|15.155
Worru'du|K10|c
Wrea|S17|o
Wroona|L15|i|11.971|14.175
Wukkar|L10|c
Wyndigal|S7|o
Xa Fel|K9|c
Xagobah|M18|o|12.89|17.711
Xeron|M14|i
Xerton|J3|w
Xo|N2|o
Xobome|N10|l
Xochtl|P6|o
Xolu|S13|h
Xoman|S9|m
Xorth|L10|c
Yabol Opa|M9|l
Yag'Dhul|L14|i|11.861|13.902
Yaga Minor|K5|o|10.036|4.208
Yalara|I21|w
Yashuvhu|F9|u
Yavin|P6|o|15.58|5.02
Yetoom|L18|m
Yhifar|L17|m
Yinchorr|L8|e|11.328|7.215
Yitabo|Q10|m
Ylesia|T12|h|19.449|11.143
Ylix|M7|m
Yn|K14|i
Yoribuunt|S8|o
Yout|L7|m
Yulant|L10|c
Yutan|P12|e
Yutusk|R5|o
Zadaria|O9|i
Zaddja|H15|o|7.227|14.151
Zakuul|D13|u|3.555|12.458
Zalori|O9|i
Zaloriis|P12|e
Zamael|K12|d
Zanbar|O7|o
Zardossa Stix|J13|l
Zaria|L17|m
Zchtek|R8|m
Zebitrope|T8|o
ZeHeth|N16|m|13.12|15.681
Zeltros|O10|i|14.527|9.698
Zenox Cluster|K13|l
Zephry|K18|o
Zerm|T10|o
Zeta|K2|w
Zhanox|K18|o
Zhar|P17|o|15.934|16.188
Zigoola|U6|w
Ziost|R4|o
Zirulast|P11|e
Zisia|S10|h
Ziugen|T12|h
Zolan|P16|m|15.708|15.279
Zonama Sekot|F13|u|5.901|12.507
Zonju|J21|w
Zorbia|H16|o
Zygerria|S4|o|18.059|3.528
Zygia|R14|m
Zyluria|L18|m`;
