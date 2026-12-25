/**
 * The galaxy's gazetteer: every named system a map of the galaxy places, as facts only: its name, its square of the standard grid (A to X by 1 to 22)
 * and the region the listing gives it. One line a system: name|square|region (d Deep Core, c Core Worlds, l Colonies, i Inner Rim, e Expansion Region,
 * m Mid Rim, o Outer Rim, u Unknown Regions, w Wild Space, h Hutt Space, which is no rule region: its region is read off its place). The listing gives
 * no place inside a square: a system is set out inside its square by its name, the same every time, where the square's own share of its region lies
 * if it can be (`approx`); a known world (worlds-data.mjs) stands where the chart puts it. Loaded only when the star chart asks for it.
 */
import { WORLDS } from "./worlds-data.mjs";
import { parseSquare, placeOfWorld, squareOfWorld, regionOf, SPOTS } from "./galaxy-grid.mjs";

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
  for ( const [name, sq, code] of listed() ) {
    const names = ALSO[name] ?? [name], worlds = names.map(n => bySlug.get(n.toLowerCase())).filter(Boolean), at = worlds.length ? placeOfWorld(worlds[0]) : null;
    // (A known world's own square, where the listing has another.)
    const square = (worlds.length && squareOfWorld(worlds[0])) || `${sq[0]}-${sq.slice(1)}`;
    const e = { name, square, region: REGIONS[code] ?? "", x: at?.x ?? null, y: at?.y ?? null, approx: !(worlds.length && SPOTS[worlds[0].name]), known: worlds.map(w => w.slug), also: worlds.map(w => w.name).filter(n => n !== name) };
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
  return (made = all);
}

const DATA = `A-Foroon|R16|o
Aaeton|K9|c
Aargau|L10|c
Aargonar|Q7|m
Abafar|N5|o
Abbaji|H16|o
Abhean|R7|m
Abo Dreth|S3|o
Abraxas|K17|m
Abregado-rae|K13|c
Abridon|J18|o
Absit|I19|o
Adari|M9|i
Adarlon|M20|o
Adin|M7|e
Adoris|L17|m
Aduba|U11|o
Adumar|J6|w
Aeneid|T10|o
Aeten|J6|w
Af'El|S8|o
Affa|M13|i
Affavan|S12|h
Agamar|M5|o
Agon|T7|o
Aguarl|N15|e
Ahakista|K3|o
Ahch-To|E13|u
Aikhibba|P13|m
Ailon|N12|i
Akrit'tar|T9|o
Akuria|M5|o
Alakatha|M16|m
Alashan|J5|w
Alassa Major|O16|m
Alderaan|M10|c
Aldraig|M10|c
Alee|R9|h
Aleen|L7|m
Algara|P15|m
Algarian|Q15|m
Algnadesh|O9|i
Algor|S6|o
Alland|K10|c
Allanteen|O14|e
Allyuen|K18|o
Almania|S5|o
Almas|P14|e
Alpheridies|O8|e
Alsakan|L9|c
Altier|O13|e
Altor|U13|o
Altratonne|S7|o
Alui|O17|m
Alzoc|P19|o
Amarin|S6|o
Ambria|O10|i
Ammuud|S4|o
Anantapar|K18|o
Anaxes|L9|c
Andalasa|P18|o
Andalia|O9|i
Andara|L13|c
Andelm IV|Q19|o
Ando|Q15|m
Andooweel|R16|o
Andosha|P15|m
Anemcoro|K5|o
Angor|K4|o
Angratha|L18|m
Ank Kit'aar|O15|m
Ankus|I7|m
Annaj|H16|o
Anoat|K18|o
Anobis|L7|m
Anorelga|K3|o
Anoth|J20|w
Ansion|I6|m
Anstares|L17|m
Antar|N12|i
Anteevy|P7|m
Antemeridias|R7|o
Antipose|U8|o
Antiquity|L18|m
Anturus|L18|m
Anx Minor|L4|o
Anzat|R7|m
Apatros|Q16|o
Aphran|K8|i
Aquaris|N7|e
Aquella|L17|m
Aquilae|N12|l
Arabanth|O9|i
Aradia|K10|c
Arami|T13|o
Arat Fraca|M12|l
Arbra|N17|o
Arcan|R6|o
Archais|O9|i
Arda|Q6|o
Argai|S6|o
Argai Minor|M9|l
Argazda|N4|o
Argovia|S14|m
Argus|P16|m
Aridus|O14|e
Aris|K5|o
Arkam|M14|i
Arkania|M8|l
Arkanis|R17|o
Arkuda|Q6|o
Arleen|T8|o
Arporatal-Lanin|K18|m
Arrgaw|N16|e
Artesia|P11|e
Aruza|I14|e
Asation|K3|o
Ashas Ree|R5|o
Askaj|M20|o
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
Atravis|L19|o
Atron|L18|m
Attahox|P12|e
Atzerri|M13|i
Austan|R16|o
Avenelle|P9|m
Averam|M18|o
Avidich|E8|u
Axxila|O5|o
Aylayl|S12|h
Azbrian|L12|c
Aztubek|K18|o
Azure|P8|m
Azzameen Station|N17|o
B-Foroon|R16|o
B'trilla|Q5|o
Babbadod|N14|i
Bacrana|O14|e
Bahalian|P18|o
Bajic|P18|o
Bakura|G16|w
Balamak|Q9|m
Baldavia|O9|i
Balis-Baurgh|K16|m
Balmorra|M10|l
Balnab|L7|m
Balosar|L12|c
Baltizaar|K7|m
Ban-Satir|S4|o
Bandomeer|O6|o
Bannistar Station|O15|m
Barab|U12|o
Baraboo|M11|c
Baradas|L8|l
Barcaria|K16|m
Bardotta|J13|l
Barenth|K8|e
Barison|Q6|o
Barkhesh|K19|o
Barlok|L8|i
Baroli|N14|e
Baros|U7|o
Barseg|S6|o
Basilisk|L9|c
Bassadro|L13|l
Bastion|K3|o
Bastooine|I17|m
Bator Bai|L18|m
Batorine|J9|l
Baummu|U8|o
Bavva|K18|o
Begeren|R4|o
Belasco|O11|e
Belassar|J8|e
Belazura|M13|l
Belderone|R6|o
Belgaroth|K13|c
Belkadan|L1|o
Bellassa|M11|c
Belnar|M9|l
Belsavis|L18|o
Beltrix III|M14|i
Bendeluum|K18|o
Bengat|J8|i
Berchest|N8|i
Beris|Q13|m
Berri|N9|i
Berrol's Donn|K19|o
Besberra|L20|o
Bescane|K3|o
Besero|L10|d
Besnia|N12|l
Bespin|K18|o
Bestine|M14|i
Betha|P4|o
Betshish|P5|o
Bettel|K18|o
Bextar|J4|o
Bhargebba|R4|o
Bheriz|U10|o
Biewa|S4|o
Biitu|K5|o
Bilbringi|J8|i
Bimin Three|N15|e
Bimmiel|N4|o
Bimmisaari|R9|m
Birgis|M3|o
Bisellia|K4|o
Bissillirus|Q10|m
Bith|M18|o
Blenjeel|Q15|m
Blimph|Q10|m
Bnar|K3|o
Bogden|M8|i
Bogo Rai|E8|u
Bomis Koori|K16|m
Bonadan|S3|o
Boonta|S8|o
Boordii|N7|e
Bootana Shagplan|S10|h
Boranda|R14|m
Borao|M14|i
Borgo Prime|M6|o
Borkyne|L15|e
Borleias|K9|l
Boro-borosa|L18|m
Borosk|K5|o
Bortras|M18|o
Bosph|Q3|o
Bosthirda|R5|o
Botajef|O6|o
Bothawui|R14|m
Botor|K12|c
Boudolayz|N12|l
Bovo Yagen|O13|e
Boz Pity|S9|m
Bpfassh|M19|o
Brentaal|L9|c
Bresnia|Q14|m
Brevost|O15|e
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
Bunduki|H16|o
Burnin Konn|K18|o
Burska|I7|m
Byblos|M12|l
Byss|K11|d
C-Foroon|R16|o
Caamas|M9|c
Cademimu|M6|o
Cadinth|S6|o
Cadma|T8|o
Cadomai|R3|o
Cal-Seti|K10|c
Calfa|O9|i
Callos|M17|o
Calonica|K16|e
Caltinia|L17|m
Calus|L15|i
Caluula|T6|o
Cambria|L10|d
Camden|O5|o
Candoria|J13|l
Cantonica|S4|o
Cantras Gola|J4|o
Cantros|J20|o
Capella|Q6|o
Capza|K4|o
Carcel|O8|e
Carest|N8|i
Cargamalis|K18|m
Carida|M9|l
Carlac|K5|o
Carlania|O9|i
Carnovia|S12|h
Carosi|P4|o
Carratos|K8|i
Carsanza|L17|m
Cartao|O8|e
Casfield|Q7|m
Cassander|K5|o
Castell|M9|l
Cathar|N6|o
Cato Neimoidia|N11|l
Celanon|O6|o
Celdaru|I8|e
Celegia|O10|e
Celwis|F8|u
Centares|R7|m
Cerea|I16|m
Cerenia|N15|e
Cezith|K4|o
Ch'hodos|R4|o
Chad|R7|o
Chalacta|R10|m
Chalcedon|I16|m
Challon|L9|c
Chamble|Q10|m
Chamm|M12|c
Champala|L8|i
Chandaar|S6|o
Chandrila|L9|c
Chanosant|O11|e
Chardaan|N13|i
Charra|P14|e
Charros|R9|m
Charubah|O9|i
Chasin|M12|c
Chazwa|M8|i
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
Christophsis|Q16|o
Chroma Zed|Q12|m
Chryya|M17|m
Churruma|J5|o
Cilpar|L13|l
Cioral|F8|u
Circumtore|S12|h
Cirrus|J6|o
Cirus|R17|o
Ciutric|N5|o
Clantaano|U12|o
Cmaoli Di|M17|o
Coachelle|P10|m
Codia|H15|m
Colla IV|N9|i
Colonial Station Cam'co|F8|u
Colonial Station Chaf|F9|u
Columex|R6|o
Columus|M11|c
Comkin V|N7|i
Commenor|N10|l
Comra|J5|o
Cona|O11|i
Concord Dawn|O7|m
Condular|M12|c
Constancia|K12|d
Contruum|O8|m
Coonee|O15|e
Copero|F9|u
Cophrigin|T7|o
Copperline|K16|e
Corann|M9|c
Corbett CLuster|I17|m
Corbos|R5|o
Corellia|M11|c
Corlass|S6|o
Cormit|F8|u
Corroth|N9|l
Corsin|M7|e
Cortina|K12|c
Corulag|L9|c
Coruscant|L9|c
Corva Yag|N20|o
Corvanni IV|N9|i
Corvis Minor|N5|o
Cotellier|N20|o
Council|K18|o
Coveway|I18|o
Craci|R4|o
Crait|N17|o
Crakull|G10|u
Cranan|R16|o
Criton's Point|K3|o
Crovna|L17|m
Crustai|H8|u
Crystan|L12|d
Csaus|F9|u
Csilla|F8|u
Cularin|P14|e
Cuvacia|K13|c
Cyax|S11|h
Cybloc|R7|o
Cyborrea|S9|h
Cyimarra|L17|m
Cyphar|L17|m
Cyrillia|O12|e
D'ian|S3|o
D'Qar|O17|o
D'rinba|K17|m
Daalang|Q12|m
Daan/Melida|P17|o
Dachat|K9|c
Dactruria|J4|o
Daemen|M16|e
Dagary Minor|M8|i
Dagelin Minor|T8|o
Dagobah|M19|o
Dahrtag|J13|c
Dakshee|M9|l
Dalchon|R17|o
Dalcretti|O8|i
Dalisor|K17|m
Dalron|J6|m
Daluuj|U13|o
Damendine|U6|o
Damoria|N11|l
Dankayo|L9|l
Danteel|M12|c
Dantooine|L4|o
Danuta|S9|m
Darada|K9|c
Darek|N11|l
Dargulli|N14|i
Darkknell|M17|o
Darlyn Boda|K18|o
Dartessex IV|N10|i
Daruvvia|O9|i
Dasoor|K18|m
Datar|L8|i
Dathomir|O6|o
Daupherm|K12|c
Davirien|R3|o
Dela|T8|o
Delacrix|T9|o
Delephr|J4|o
Dellalt|T6|o
Delle|L9|l
Delphon|K18|o
Delrakkin|K21|o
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
Dennogra|S8|o
Denon|N13|i
Denova|N7|o
Dentaal|K13|c
Derellium|S6|o
Derra|N15|e
Desevro|S6|o
Despayre|L5|o
Devaron|M13|l
Devon|L5|o
Deysum|Q10|m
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
Dolla|L18|o
Donadus|J13|i
Doniphon|Q4|o
Donovia|O9|e
Doreen|L18|m
Dorin|J8|e
Dorlo|L19|o
Dornea|U7|o
Dorvalla|M18|o
Dosuun|H20|w
Douglas|U8|o
Dra|R4|o
Drackmar|O6|o
Dractu|Q13|m
Dramassia|L18|m
Draria|M7|e
Draukyze|R6|o
Dravian Station|N18|o
Drearia|L8|i
Dreena|O9|i
Dremulae|M10|d
Dressel|Q13|m
Drexel|Q18|o
Droecil|M15|e
Drog|R4|o
Drogheda|Q11|m
Dromund Kaas|R5|o
Drongar|T5|w
Droxu|T11|o
Drualkiin|T10|o
Druckenwell|P15|m
Du Hutta|S11|h
Dubrava|T13|o
Dubrillion|K3|o
Duinarbulon|S6|o
Dulathia|P8|m
Dulin|K14|i
Dulvoyinn|K12|d
Durace|H6|u
Durgen's Star|P6|o
Durkteel|Q10|m
Duro|M11|c
Duroon|S4|o
Eadu|U10|o
Eamus|L13|c
Ebaq|M11|d
Ebra|L6|m
Echnos|L17|m
Eclipse|L11|d
Ediorung|O9|i
Edusa|O5|o
Eiattu|L17|m
Eibon|S6|o
Ejolus|M8|i
Ekibo|R3|w
Elamposnia|Q5|o
Elbara|J17|m
Elgit|T10|h
Eliad|M20|o
Elom|R5|o
Elrood|M20|o
Elshandruu Pica|O18|o
Emberlene|P12|e
Emmer|S5|o
Empress Teta|L10|d
Enarc|O17|m
Endex|J5|o
Endor|H16|o
Endor Gate|H16|o
Endoraan|K4|o
Endregaad|S5|o
Enisca|M13|l
Entralla|K4|o
Entuur|L6|m
Eol Sha|P3|o
Epica|L15|e
Equanus|K3|o
Er'Kit|M6|o
Erai|P11|e
Eredenn|T6|o
Ereesus|N4|o
Eriadu|M18|o
Eridicon|T6|o
Erilnar|T8|o
Ertegas|K18|o
Erysthes|S4|o
Esfandia|I6|w
Eshan|N8|i
Esseles|L9|c
Ession|S4|o
Etti|S4|o
Euceron|Q7|m
Excarga|T16|o
Exodeen|M12|l
Fabrin|O12|e
Fadden|N11|i
Faldos|K20|o
Falko|U8|o
Falleen|P15|m
Far Indosa|P6|o
Far Pando|S13|h
Farana|S3|w
Farnica|O9|i
Faro|N10|l
Farquar|Q11|m
Farrfin|K9|c
Farstine|P17|m
Farstone|K18|m
Febrini|O9|i
Fedalle|M10|c
Fedje|L5|o
Feena|Q5|o
Feenix|K17|m
Feldwes|Q6|o
Felucia|R6|o
Fengrine|L18|m
Fennesa|K14|i
Ferro|Q4|o
Fest|L5|o
Feswe Corridor|P5|o
Feswe Minor|P5|o
Feswe Prime|P5|o
Fether|S3|o
Fibuli|S3|o
Filordis|N8|i
Firrerre|H16|o
Florn|T5|o
Florrum|R5|o
Fodro|K4|o
Foerost|L10|c
Foless|M13|l
Fondor|L13|l
Formos|T10|o
Fornax|J7|m
Forsen|K5|o
Foundry|N10|l
Frego|L13|c
Fresia|K10|c
Froswythe|M13|l
Fwatna|K20|o
Fwillsving|T10|o
G'wenee|N6|o
Gabredor|K4|o
Gacerian|N15|e
Gala|Q7|o
Galand|K10|c
Galantos|K10|c
Galidraan|R6|o
Gallinore|O9|i
Galvoni|K9|c
Gama|L12|c
Gamor|O14|e
Gamorr|T14|o
Ganath|R12|h
Gand|T8|o
Gandeal|M12|c
Gandolo|M5|o
Gannaria|H15|o
Ganthel|L9|c
Garel|U7|o
Gargon|O7|o
Garnib|L18|o
Garos|P7|m
Garqi|K5|o
Gaulus|S17|o
Gaurick|S4|o
Gavryn|Q8|m
Gbu|T6|o
Gedi|R16|o
Gelda|J4|o
Gelviddis Cluster|N9|i
Genassa|M7|m
Gendrah-Narvin|N13|i
Generis|L5|o
Genian|P10|m
Genon|N13|i
Geonosis|R16|o
Geris|O7|m
Geroon|I8|m
Gerrard|K12|c
Gerrenthum|K18|o
Gestrex|T9|o
Gholondreine|K15|e
Ghorman|L13|l
Gibbela|L5|o
Gigor|R4|o
Giju|L13|l
Gilatter|I7|m
Gizer|P8|e
Glade|P5|o
Glee Anselm|J7|m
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
Gravlex Med|L4|o
Gree|L2|o
Grizmallt|L9|c
Gromas|Q7|m
Groth|S11|h
Guiteica|J4|w
Gulma|P3|w
Gulvitch|Q6|o
Gwori|K4|o
Gyndine|O12|e
H'ratth|N10|i
Habassa|Q16|m
Had Abbadon|L10|d
Hakassi|M11|d
Halm|J16|m
Halmad|N6|o
Handooine|S7|o
Hapes|O9|i
Har Binande|J16|e
Harloen|O6|o
Harrin|L15|i
Harterra|O9|i
Haruun Kal|M17|m
Haseria|P15|m
Hast|U6|w
Haverling|K5|o
Havricus|N12|l
Heffrin|R17|o
Helska|L2|o
Hemei|M12|c
Hensara|N11|l
Heptalia|M14|i
Herdessa|Q16|m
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
Hok|M9|l
Holess|R14|m
Hollastin|S12|h
Honoghr|T10|o
Horuz|L5|o
Hosko|S11|h
Hosnian Prime|M12|c
Hosrel|U8|o
Hoth|K18|o
Houche|H16|o
Hovan|L18|m
Hoylin|P13|m
Huk|J4|w
Huldamun|R17|o
Hull's Star|S3|w
Huloon|S11|h
Humbarine|M10|c
Hutlar|L18|m
Hyabb|K9|c
Hynah|O5|o
Hypori|S16|o
Iast|J17|m
Ibanjji|N4|o
Ichtor|K16|m
Iego|T7|o
Ifmix|M9|l
Iktotchon|O14|e
Iliabath|R4|o
Illarreen|T16|o
Illodia|K13|c
Illoud|O9|e
Ilos|R10|h
Ilos Minor|R10|h
Ilum|G7|u
Immalia|K8|e
Imynusoph|J21|o
Indellian|K18|o
Indobok|P15|m
Indu San|Q7|o
Indupar|M17|m
Ingo|R8|m
Inysh|J12|c
Iol|I10|u
Ione|K18|o
Iope|L10|d
Iotra|S8|o
Iphigin|L13|c
Iridium|L5|o
Iridonia|J7|m
Irith|S11|h
Isde Naha|K18|o
Iseno|N13|i
Ishanna|O12|e
Isiring|L5|o
Isis|K18|o
Iskalon|R16|m
Ison|K18|o
Issagra|S4|o
Issor|R17|o
Itani|N14|i
Ithor|M6|m
Ithull|O10|i
Ixtlar|L10|c
J't'p'tan|K10|c
Jabiim|S7|o
Jaciprus|M11|c
Jaemus|K4|o
Jagomir|Q5|o
Jaguada|R5|o
Jakku|I13|i
Jalarren|L18|m
Jaminere|S6|o
Jamiron|F8|u
Janara|L14|i
Jandur|J14|i
JanFathal|K6|o
Janodral Mizar|S5|o
Jarnollen|L7|m
Jatir|L9|l
Javin|K18|o
Jazbina|M8|e
Jedha|H10|m
Jelucan|Q4|o
Jendorn|O8|e
Jerne|N4|o
Jerrilek|L10|d
Jerrist|S4|o
Jestan|M7|e
Jeyell|Q8|m
Jilrua|R12|h
Jiroch|K17|m
Jodaka|O9|i
Joiol|M8|i
Jomark|R7|o
Joodrudda|S4|o
Jovan|P6|o
Jovaria|O9|i
Jubilar|T7|o
Junction|O5|o
Junkfort Station|T8|o
Jurzan|M15|e
Juvex|L18|m
K'ath|L18|m
k'Farri|O9|i
K'taktaxka|J14|i
Kaal|K17|m
Kabal|N18|o
Kabray|P15|m
Kadavo|S4|w
Kafane|S9|h
Kail|R3|o
Kailor|L10|c
Kal'Shebbol|M21|o
Kalaan|J7|m
Kalarba|P15|m
Kalee|J4|w
Kalevala|O7|o
Kalgo|L18|m
Kaliida Shoals|O17|m
Kalinda|O16|m
Kalishik|Q6|o
Kalist|K12|d
Kalki Nebula|L5|o
Kalkovak|S8|m
Kalla|S4|o
Kalsunor|R5|o
Kamar|S3|o
Kamdon|U7|o
Kamino|S15|o
Kamur|L18|m
Kanaver|S5|o
Kaon|S6|o
Karazak|P19|o
Kardura|L17|m
Karfeddion|L18|m
Karideph|M20|o
Karlinus|O16|m
Karra|J19|o
Karsten's World|Q6|o
Karvoss|M12|c
Kashyyyk|P9|m
Kassido|L17|m
Katarr|O8|m
Kath|M17|m
Kattada|M10|l
Kayri|I15|e
Kedorzha|L18|m
Keeara Major|K10|d
Kegan|T9|o
Keitum|J6|m
Kelada|M13|l
Keldooine|R10|h
Kelrodo-Ai|L18|o
Kemal Station|R16|o
Kerkoidia|N15|e
Kesh|U10|w
Keskin|J18|o
Kesmere|L4|o
Kesmere Minor|L4|o
Kessel|T10|o
Ket|O9|i
Ketal|L14|i
Ketaris|L5|o
Khar Delba|R5|o
Khomm|L12|d
Khubeaie|R17|o
Kidiet Olgo|L9|c
Kidriff|M8|e
Kiffu|L14|i
Kile|S7|o
Kimm Aurek|L18|m
Kimm Besh|L18|m
Kimm Cresh|L18|m
Kinooine|J21|w
Kinoss|E8|u
Kinyen|L15|e
Kir|S3|o
Kira|N15|e
Kirdo|N19|o
Kiribi|L9|l
Kiros|L8|e
Kirtania|P4|o
Kirtarkin|K18|o
Kitel Phard|J12|c
Kiva|O7|m
Klasse Ephemora|F9|u
Klatooine|S9|h
Kleeva|R11|h
Kli'aar|P5|o
Kloper|N9|i
Kluistar|M8|l
Knolstee|R3|o
Knores|L17|m
Koba|J16|m
Kobaria|M12|c
Koda Station|I18|o
Kodai|R6|o
Koensayr|N12|l
Koiogra|R16|o
Kokash|J10|c
Kol Huro|N4|o
Kolanda Station|S14|o
Komnor|S8|o
Kooriva|M14|i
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
Korriban|R5|o
Korriz|R4|o
Korvaii|L7|m
Kothlis|R14|m
Kowak|S16|o
Krann|O15|e
Krant|R14|m
Krayiss|R4|o
Kril'Dor|I7|m
Krinemonen|U6|o
Kriselist|K16|m
Kroctar|N7|i
Kromus|P7|m
Krylon|P5|o
Ktil|N9|i
Kuar|K10|d
Kuat|M10|c
Kubindi|T9|o
Kumru|K18|o
Kuna's Eye|H16|o
Kuna's Fist|H16|o
Kuna's Horn|H16|o
Kuna's Tail|H16|o
Kuna's Tooth|H16|o
Kushibah|P5|o
Kwenn|R10|m
Kwevron|K4|o
Kwookrrr|Q9|m
Laakteen Depot|L13|l
Ladarra|P5|o
Laertos|L14|i
Lafra|R4|o
Lah'mu|L4|o
Lahag Erli|J15|e
Lahsbane|R15|m
Lalmy'ash|O9|i
Lamaredd|S18|w
Langoona|S10|h
Lankashiir|N11|l
Lannik|R13|m
Lansono|L12|c
Lant|S8|o
Lanteeb|I17|o
Lanthe|M16|m
Lantillies|P8|m
Las Lagon|M13|i
Lasan|P20|w
Lavisar|M7|m
Lazerian|N15|e
Lekua|T8|o
Lelmra|P14|m
Lemmi|O9|i
Lenico IV|L6|o
Lequabis|I14|e
Leria Kerlsil|M10|c
Leritor|Q15|m
Lettow|M11|c
Levian|N8|i
Lexrul|Q10|m
Lialic|K12|d
Lianna|S6|o
Linuri|P15|m
Lipsec|I18|o
Lirra|U12|o
Listehol|Q4|o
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
Lorahns|P14|m
Loretto|M11|c
Loronar|M12|l
Lorrd|N4|o
Lorta|J17|m
Lothal|U7|o
Lotho Minor|I17|o
Lovola|O9|i
Low'n|Q8|m
Lowick|U9|o
Lucazec|Q6|o
Lujo|L12|c
Lur|R4|o
Lutrillia|J18|o
Lwhekk|C16|u
Lyran|S15|o
Lythos|S3|o
M'haeli|N15|e
M'Hanna|T11|h
Ma'ar Shaddam|N20|o
Maires|O9|i
Majoor|N15|e
Makeb|Q13|m
Makem Te|S5|o
Malachor|S4|o
Malador|L17|m
Malagarr|V8|w
Malastare|N16|m
Maldra|U8|o
Malestrom Nebula|K5|o
Mall'ordian|R3|o
Malrev IV|P6|o
Maltha Obex|O3|o
Mamendin|K9|c
Manaan|O11|i
Manda|R15|m
Mandalore & Concordia|O7|o
Mandell|R14|m
Manforgon|L17|m
Mannova|Q5|o
Manpha|K20|o
Manress|N9|i
Mantan|U6|o
Mantessa|M8|i
Mantooine|L5|o
Manwess|N9|l
Maridun|Q6|o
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
Mechis III|L14|i
Media|S4|o
Medth|M17|m
Mek va Uil|O13|e
Melnea's World|R16|o
Mendicat|I8|e
Mephout|H20|w
Merakai|K9|c
Merren|O14|e
Merson|O10|i
Meryx Minor|O19|o
Messert|Q10|m
Metalorn|R8|m
Metellos|K9|c
Mev|K18|o
Mexeluine|K18|o
Mijos|K18|o
Mika|R17|o
Milagro|O14|e
Milarian|R16|m
Millinar|O9|i
Milvayne|L8|i
Mimban|O12|e
Minashee|K5|o
Mindabaal|J13|i
Mindor|M8|i
Minntooine|T6|o
Mirial|Q4|o
Miztoc|K17|m
Modus|O9|i
Mogoshyn|P5|o
Mokk IX|N10|i
Molavar|S15|o
Moltok|L5|o
Momansi|O15|e
Mon Calamari|U6|o
Mon Gazza|Q16|m
Monastery|Q14|m
Mondress|J7|e
Monhudle|K5|o
Monor|P15|m
Montitia|J15|e
Moonus|R14|m
Moorja|L15|i
Moralan|T10|h
Mordagon|P12|e
Morellia|S3|w
Morishim|K5|o
Mortis|K2|w
Mossak|R6|o
Motexx|M13|l
Mrlsst|L13|l
Msst|P7|m
Mugaar|K18|m
Mulatan|S10|h
Mullan|T6|o
Munto Codru|T6|o
Murgo|I7|m
Murk|H16|o
Murkhana|S6|o
Mussubir|L17|m
Mustafar|L19|o
Muunilinst|K4|o
Muzara|K8|e
Mygeeto|K5|o
Myomar|J7|e
Myrkr|N7|i
Mytaranor|P10|m
Mytus|S3|w
N'Zoth|K10|c
Naalol|L17|m
Naboo|O17|m
Nadiem|U11|o
Najarka|J19|o
Najiba|R17|o
Nal Hutta & Nar Shaddaa|S12|h
Nam Chorios|R6|o
Nam'ta|L5|o
Namadii|I6|m
Nantama|L17|m
Nanth'ri|Q12|m
Nantuker|O9|i
Naos|S18|w
Naporar|F8|u
Nar Bo Sholla|R10|h
Nar Chunna|S10|h
Nar Haaska|T11|h
Nar Kaaga|S13|h
Nar Kreeta|S10|h
Nara|L9|l
Nars|L17|m
Natalon|K16|e
Nathema|S4|o
Nazzri|P9|e
Near Indosa|P6|o
Near Pando|S14|h
Nedij|Q19|o
Needan|I20|w
Neelanon|L17|m
Neelgaimon|Q3|o
Neimoidia|M10|l
Nelvaan|Q16|o
Nentan|K7|m
Nepoy|L17|m
Neshtab|K8|i
Nessem|M8|e
New Alderaan|T6|o
New Apsolon|P10|m
New Ator|R16|o
New Bakstre|K5|o
New Balosar|K16|e
New Cov|P14|m
New Cylimba|L17|m
New Heurkea|U6|o
New Holstice|R7|m
New Plympto|M11|c
Nexus Ortai|Q14|m
Nez Peron|O5|o
Nfolgai|R4|o
Nicht Ka|R5|o
Nierport|L8|l
Nigel|N16|m
Nim Drovis|R7|o
Nimat|T8|o
Nimban|S10|h
Nimia|S9|h
Ninn|R3|o
Ninzan|P17|m
Nirauan|I5|w
Nivek|O14|e
Nixor|Q12|m
Nizon|R7|o
Nkllon|L16|e
Noe'ha'on|K16|e
Nooli|Q13|m
Noonar|M6|o
Noquivzor|K9|l
Norah|L14|i
Noris|F8|u
Norkronia|K10|c
Norval|T9|o
Nothoiin|K18|o
Nouane|N8|i
Novi|O9|i
Nubia|M11|c
Null|N7|m
Nuralee|N16|m
Nuswatta|S6|o
Nuvar|N17|m
Nyny|T7|o
Nyriaan|N7|m
O'reen|H13|u
Obana|R16|o
Obredaan|K6|m
Obroa-skai|N8|i
Ocsin|S3|o
Odacer-Faustin|Q5|o
Odik|K11|d
Odryn|N7|o
Ogem|L17|m
OHS1782-03|T7|o
OHS2132-04|T7|o
OHS3842-03|T7|o
OHS4140-02|T7|o
Ojom|M11|d
Old Mankoo|N17|m
Omar|K13|l
Omonoth|M8|i
Ompersan|K5|o
Omwat|N18|o
Onderon & Dxun|O9|i
Ool|E8|u
Ooo-temiuk|R16|o
Oovo|S8|o
Ophideraan|K13|l
Opiteihr|M16|m
Orax|L20|o
Ord Adinorr|R7|o
Ord Antalaha|L8|l
Ord Biniir|L5|o
Ord Canfre|K5|o
Ord Cantrell|K6|o
Ord Cestus|O6|o
Ord Grovner|O18|o
Ord Ibanna|M17|o
Ord Lithone|L8|i
Ord Mantell|L7|m
Ord Mirit|K9|l
Ord Pardron|R15|m
Ord Radama|Q5|o
Ord Sedra|K4|o
Ord Sigatt|N6|o
Ord Tessebok|K6|m
Ord Thoden|J4|o
Ord Tiddell|Q7|m
Ord Trasi|L4|o
Ord Varee|J7|m
Ord Vaug|L15|e
Ord Vaxal|N13|i
Ordo|O7|o
Orelon|O9|i
Oricon|P3|o
Orinda|K6|m
Orleon|Q8|m
Orn Kios|K18|o
Ornfra|F8|u
Orondia|S11|h
Orron|S4|o
Orto Plutonia|P19|o
Orvax|R17|o
Oseon|T8|o
Oslumpex|S4|o
Osmani|L18|m
Ossel|L18|o
Ossiathora|L17|m
Osssorck Nebulae|J12|c
Ossus|R6|o
Ota|Q10|m
Ottabesk|M11|d
Outland Transit|T12|h
Ovise|H16|o
Oyokal|E8|u
Ozu|K18|o
Pa Tho|K14|i
Pakuuni|T6|o
Palanhi|K9|l
Palawa|L10|c
Pallaxides|N7|o
Pammant|U6|o
Pamorjal|N14|e
Panatha|H16|o
Pantolomin|K9|c
Pantora|P19|o
Paonid|O8|i
Paqualis III|L8|i
Paqwepor Major|P15|m
Parada|L17|m
Paramatan|L17|m
Parcelus Minor|O12|e
Parkis|M10|l
Parshoone|J4|w
Parthovian Cluster|T4|w
Pasmin|S6|o
Patitite Pattuna|L7|m
Paulking|U8|o
Pavo Prime|N10|i
Pax|N16|e
Peg Shar|R8|m
Pencael|M12|l
Pendari|K16|e
Pengalan|O8|i
Per Lupelo|L8|i
Peragus II|Q4|o
Pergitor|M20|o
Perin|S3|o
Perithal VI|N13|i
Perma|M11|c
Pesfavri|G8|u
Pesmenben|Q11|m
Petabys Station|J16|m
Phaeda|L6|o
Phaegon_III|N17|o
Phaseera|P8|m
Phateem|N8|i
Phelope|O9|i
Phindar|P6|o
Pho Ph'eah|P5|o
Phu|J13|l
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
Ploo|N7|e
Plooma|L3|o
Pluthan|U8|w
Poderis|M8|i
Polis Massa|K20|o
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
Prakith|K10|d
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
Pzob|T15|o
Q'mara|L18|m
Qat Chrystac|L16|e
Qiilura|L7|m
Qina|H16|o
Qonto|J3|w
Quaensan Prime|J17|m
Quamar|K17|m
Quarzite|M13|i
Quas Killam|P10|e
Quelii|O6|o
Quell|Q6|o
Quellor|N12|l
Quermia|S5|o
Ques|S8|h
Quesaya|L15|e
Quesh|S10|h
Questal|J12|c
Queyta|M19|o
Quintas|J19|o
R-Duba|T15|o
R'alla|S3|o
Radnor|Q16|m
Rafa|T8|o
Ragith|N15|e
Ragna|Q16|m
Rago|I7|m
Ragoon|K9|c
Rainboh|O9|i
Rainos CLuster|L15|e
Raithal|M9|l
Rakata Prime|G11|u
Rakhuuun|P9|m
Ralltiir|L9|c
Ramordia|N15|e
Rampa|S4|o
Rampa Minor|U12|o
Randon|Q10|m
Rannon|T17|o
Ranroon|R5|o
Rasterous|O10|i
Rattatak|H16|o
Raxus|S5|o
Raxxa|M10|c
Raydonia|O6|o
Rbollea|O9|i
Rearqu Cluster|P8|m
Reboam|O9|i
Recopia|M11|c
Red Nebula|G21|w
Reecee|J8|i
Refnar|T6|o
Reginard|T6|o
Rehemsa|M11|c
Relatta|N8|i
Relephon|O9|i
Reltooine|R3|o
Renatasia|U8|o
Rendili|M11|c
Renillis|L14|i
Rentor|F8|u
Resht|N10|l
Resti Kel|L18|m
Retep|Q16|m
Rettna|Q11|m
Reuss|P18|o
Revyia|L2|o
Reytha|O12|e
Rhelg|R5|o
Rhen Var|R6|o
Rhigar|E9|u
Rhinnal|L9|c
Rhommamool|N13|e
Riflor|J16|m
Riileb|T12|h
Rimcee Station|J3|o
Rindao|L17|m
Ring of Kafrene|J15|e
Ringneldia|T8|o
Ringo Vinda|R7|m
Rinn|U12|o
Rintonne|P16|m
Rishi|S15|o
Rnda|T10|o
Roche|Q8|m
Rodia|Q16|o
Roldalna|N16|m
Romin|Q8|m
Rondai|J8|i
Ronyards|N13|i
Roon|S15|o
Roona|L15|e
Ropagi|N16|e
Roqoo Depot|O9|i
Rorak|S12|h
Rorgam|P10|m
Rothana|T15|o
Roundtree|M14|i
Roxuli|I8|e
Rrulinn|K17|m
Ruan|K10|c
Rudrig|S6|o
Rugosa|O17|o
Ruisto|U6|o
Rulaar|L17|m
Runaway Prince|R11|h
Rustibar|J7|m
Rutan|L20|o
Ruul|M10|c
Ruuria|Q3|o
Ruusan|P11|m
Rydonni Prime|M11|c
Ryloon|J5|o
Ryloth|R17|o
Ryndellia|O17|m
Rynmar|O9|i
Ryoone|I17|o
Ryvellia|O14|e
Saclas|S4|o
Sacorria|M11|c
Saffalore|S4|o
Sagar|N13|i
Saijo|K20|o
Saila Na|K18|o
Sakidopa|S11|h
Sakiduba|S11|h
Sakifwanna|T11|h
Sakiya|S11|h
Saleucami|S8|o
Salient|S3|o
Salin|N5|o
Salliche|K10|c
Salvara|Q8|m
Samaria|M11|c
Sanbra|O17|o
Sanctuary|U7|o
Sanjin|M13|l
Sanrafsix|N17|o
Sanyassa|H16|o
Sanza|P14|m
Saqqar|T11|h
Sarapin|M10|c
Sargon|O9|i
Sarka|Q8|m
Sarko|O12|e
Sarrish|K16|e
Sarvchi|F9|u
Savareen|Q16|o
Scardia|P12|e
Scarif|S15|o
Schesa|F8|u
Scillal|T8|o
Scipio|K5|o
Sedesia|O16|m
Sedratis|M11|c
Seelos|Q4|o
Selab|O9|i
Selenius|L17|m
Seline|M3|o
Selitan|P6|o
Selsor|O14|e
Seltos|N16|m
Selvaris|I9|i
Sembla|S5|o
Senex|L17|m
Sennex|O9|i
Seoul|H20|w
Sepan|P13|e
Serat|L18|m
Serenno|P5|o
Sermeria|O8|e
Sernpidal|L3|o
Serroco|N7|e
Sestria|M13|c
Sev Tok|Q11|m
Sevarcos|N19|o
Seyugi|M11|c
Shadda-Bi Boran|O18|o
Shador|Q13|m
Shalam|M7|i
Sharb|F8|u
Sharlissia|N18|o
Shasfath|J14|i
Shaum Hii|N5|o
Shawken|L9|c
Shaylin|T6|o
Shedu Maad|O9|i
Shelkonwa|M9|l
Shibric|N14|i
Shiffrin|T15|o
Shihon|E8|u
Shili|L8|e
Shimia|R17|o
Shinbone|T17|o
Shiva|L21|w
Shola|U14|o
Shoon|L18|m
Shuldene|J18|o
Shulstine|M9|l
Shulxi|L12|c
Shumavar|L19|o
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
Sinton|I7|m
Sionia|S10|h
Sirpar|R17|o
Siskeen|R17|o
Sivoria|O9|i
Skako|L9|c
Skartis|L17|m
Skeebo|U8|o
Skor|M20|o
Skorrupon|N7|m
Skustell Cluster|N19|o
Skye|H19|o
Skynara|P19|o
Sleheyron|S10|h
Sluis Van|M19|o
Smarteel|U14|w
Smuggler's Run|S18|o
Sneeve|Q10|m
Sochi|M9|i
Socorro|Q17|o
Solibus|K15|e
Somov Rit|R15|m
Sorjus|R7|o
Sorrus|O5|o
Soullex|P3|o
Soun|J8|e
Spefik|L5|o
Spice Terminus|P18|o
Spintir|Q6|o
Spira|L10|c
Spirador|Q14|m
Spirana|N13|i
Sposia|F8|u
Sriluur|S8|o
Stalsinek|O9|i
StarForge Nebula|M17|m
Starswarm Cluster|L10|d
Stassia|K10|c
Station 88|J7|m
Steelious|K13|c
Stend|P17|o
Stenos|R5|o
Stobar|M15|e
Stygeon Prime|Q7|o
Suarbi|O19|o
Subterrel|L20|o
Sukkult|L14|i
Suliana|L18|m
Sullust|M17|o
Sump|I18|o
Surcaris|O7|m
Surron|O13|e
Svivren|O19|o
Svolten|R4|o
Swellen|L20|o
Sy Myrth|S7|o
Symbia|K10|d
Syned|N17|o
Syngia|R5|o
Syvris|T13|o
T'surr|P12|e
Taanab|O8|i
Taboon|O10|i
Takodana|J16|m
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
Tammuz-an|T14|o
Tandankin|R6|o
Tandun|P5|o
Tangrene|O4|o
Tanjay|K9|c
Tantive|Q4|o
Tar Mordren|K16|e
Tarabba|M19|o
Taral V|U7|o
Targon|U7|w
Tarhassan|O11|e
Taris|N7|o
Tarmidia|O13|e
Tarnoonga|R17|o
Taroon|N20|o
Tarsa|L17|m
Tarsunt|R14|m
Tasariq|J14|i
Tashtor Seneca|J16|m
Taskeed|S7|o
Taspir III|J4|o
Tatooine|R16|o
Tauber|L14|i
Taul|J18|o
Teardrop|M9|l
Tekurr'k|L18|m
Telaris|T6|o
Telerath|N7|i
Telkur Station|O9|i
Telos|Q4|o
Telti|N10|i
Tenara|Q6|o
Tepasi|L9|c
Terephon|O9|i
Terman|S8|h
Terminus|K20|o
Terr'Skiar|P10|m
Terrijo|O12|e
Tertiary Feswe|P6|o
Tertiary Kesmere|L4|o
Teth|U12|o
Teya IV|M7|e
Teyr Vulvarch|L13|l
Thaere|O14|e
Thakwaa|I19|o
Thalassia|P4|o
Thanium|R6|o
Thape|Q15|m
The Cometwash|Q6|o
The Godsheart|T11|h
The Maw|T10|o
The Red Twins|I7|m
The Redoubt|H7|u
The Ring|K18|o
The Wheel|R7|m
Thearterra|E8|u
Thebeon|K12|c
Thermon|L17|m
Theselon|O9|i
Thesme|O5|o
Thila|Q4|o
Thisspias|O8|e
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
Thyferra|L14|i
Tibrin|L18|m
Tibro|N9|l
Tierfon|O7|e
Timora|G16|o
Tinallis|L18|m
Tinnel|M12|c
Tinoon|K18|o
Tinta|O9|i
Tion|S5|o
Tirahnn|N8|i
Tirsa|S4|o
Tisht|T11|h
Tiss'sharl|R4|o
Tlactehon|O13|e
Togominda|K18|o
Togoria|P9|m
Tokmia|K18|o
Tol Amn|R11|h
Tomo-Reth|L14|i
Toola|S5|o
Toong'l|T7|o
Toprawa|P5|o
Torn Station|P10|m
Torolis|Q13|m
Torque|P6|o
Tosste|L19|o
Tothis|S3|o
Tovarskl|J4|w
Toydaria|R11|h
Trammen|O11|e
Trammis|U8|o
Trancret|Q7|m
Trandosha|P9|m
Transel|L13|l
Tranthellix|L18|m
Trantor|M10|c
Trasse|Q8|m
Trassitan|L3|o
Tregillis|M15|e
Trellen|M11|c
Trenwyth|I16|o
Trevi|N17|m
Trevura|K14|i
Trian|R3|w
Triewahl|M7|m
Triffis|O15|m
Trigalis|P17|o
Trindello|H16|o
Trinovat|P6|o
Triton|M18|o
Trogan|R7|o
Troiken|S4|o
Troos|Q5|o
Troska|J6|o
Trunska|J13|l
Truuine|O11|i
Tshindral|M17|m
Tsoss Beacon|L11|d
Tsyk|T13|h
Tumani|O9|i
Tund|U8|o
Turkana|T6|o
Twith|K9|c
Tyed Kant|M10|c
Tyluun|L18|m
Tynna|N14|e
Tythe|Q16|o
Tython|L10|d
Tyus Cluster|N16|m
Uaua|U8|o
Uba|J6|m
Ubrikkia|Q10|m
Ukatis|L15|i
Ukio|S15|o
Ulda Frav|P11|e
Ulicia|S3|o
Ulmatra|S10|h
Ultaar|R8|m
Umbara|P10|e
Umgul|N16|m
Umthyg|K18|m
Unagin|T13|o
Uogo'cor|Q10|m
Uphrades|M8|i
Uquine|N10|l
UR-1060|H16|o
UR-2650|H16|o
UR-3741|H16|o
UR-8827|H16|o
UR-9353|H16|o
Urce|L6|m
Urdur|S4|o
Usk|T10|h
Usnia|L18|m
Usta|Q6|o
Ut|O9|i
Utapau|N19|o
Utaruun|R16|o
Utegetu Nebula|I8|m
Utrost|L9|c
Uviuy Exen|L9|l
Uyter|P9|m
Vaal|P5|o
Vaathkree|S8|o
Vaced|J7|m
Vactooine|R16|o
Vakkar|K9|l
Vaklin|M14|i
Valc|J4|o
Valgauth|P9|e
Vallusk Cluster|Q6|o
Valorsi|L17|m
Valrar|J7|m
Vandelhelm|M15|e
Vandor|P14|m
Vandyne|O5|o
Vanik|L14|i
Vanjervalis|N11|l
Vanquo|O6|o
Varadan|L18|m
Varl|S11|h
Varonat|K18|o
Varristad|S15|o
Varvrona|K3|o
Vasch|R17|o
Vasha|H16|o
Vassek|I17|o
Vaykaaris|K13|l
Vaynai|S4|o
Velabri|S18|w
Velga|L18|m
Velmor|P7|m
Velusia|L9|c
Vena|P9|e
Venaari|O8|m
Vendaxa|O14|e
Venestria|K4|o
Venjagga|K9|l
Ventooine|P3|o
Veragi|L3|o
Verdanth|N17|o
Vergesso|P18|o
Vergill|O9|i
Vernet|N14|e
Veroleem|I6|u
Veron|L17|m
Vestar|N20|o
Vex|H16|o
Vexta|J4|o
Vicondor|J7|m
Vindalia|L13|l
Vinsoth|N5|o
Virgillia|I18|o
Virujansi|O10|i
Vjun|Q6|o
Vladet|N11|l
Vogel|M16|m
Vohai|O18|o
Void Station|R14|m
Voktunma|M11|c
Volik|H7|u
Voltare|K8|i
Von-Alai|O8|e
Vondarc|M16|m
Vontor|S9|h
Voon|K9|c
Voorsbain|L18|m
Vor Deo|R17|o
Vorsia|N9|i
Vortex|K7|m
Vorzyd|R6|o
Voss|S6|o
Vuchelle|L5|o
Vulcar|L18|m
Vulpter|L10|d
Vulta|N7|m
Vultar|L10|c
Vuma|M10|c
Vurdon Ka|M9|i
Vuzsa|R16|o
Vykos|L5|o
Wakeelmui|L9|l
Walalla|J13|i
Walinor|M7|m
Wann Tsir|P13|e
Wayland|N7|o
Weerden|K9|c
Wetyin's Colony|Q5|o
Whelori|K13|l
Wistril|K6|o
Wobani|R8|m
Wodan|O9|i
Womrik|Q15|m
Woostri|M16|e
Worru'du|K10|c
Wrea|S17|o
Wroona|L15|i
Wukkar|L10|c
Wyndigal|S7|o
Xa Fel|K9|c
Xagobah|M18|o
Xeron|M14|i
Xerton|J3|w
Xo|N2|o
Xobome|N10|l
Xochtl|P6|o
Xolu|S13|h
Xoman|S9|m
Xorth|L10|c
Yabol Opa|M9|l
Yag'Dhul|L14|i
Yaga Minor|K5|o
Yalara|I21|w
Yashuvhu|F9|u
Yavin|P6|o
Yetoom|L18|m
Yhifar|L17|m
Yinchorr|L8|e
Yitabo|Q10|m
Ylesia|T12|h
Ylix|M7|m
Yn|K14|i
Yoribuunt|S8|o
Yout|L7|m
Yulant|L10|c
Yutan|P12|e
Yutusk|R5|o
Zadaria|O9|i
Zaddja|H15|o
Zakuul|D13|u
Zalori|O9|i
Zaloriis|P12|e
Zamael|K12|d
Zanbar|O7|o
Zardossa Stix|J13|l
Zaria|L17|m
Zchtek|R8|m
Zebitrope|T8|o
ZeHeth|N16|m
Zeltros|O10|i
Zenox Cluster|K13|l
Zephry|K18|o
Zerm|T10|o
Zeta|K2|w
Zhanox|K18|o
Zhar|P17|o
Zigoola|U6|w
Ziost|R4|o
Zirulast|P11|e
Zisia|S10|h
Ziugen|T12|h
Zolan|P16|m
Zonama Sekot|F13|u
Zonju|J21|w
Zorbia|H16|o
Zygerria|S4|o
Zygia|R14|m
Zyluria|L18|m`;
