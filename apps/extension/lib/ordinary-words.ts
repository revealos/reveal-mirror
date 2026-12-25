/**
 * Words that say how something is asked, not what it is about. A question with any other word in it
 * is about something Mirror may not have, so it must not be given the figures of the whole practice.
 */
const ORDINARY = new Set(
  `a aah about above absolute absolutely account accounted accounts accuracy accurate across act
  activities activity actual actually add added adding additional advisory after afterwards again
  against ago ah ahead all allocated almost alone along already alright also although altogether
  always am amount amounts an and annoyed annoying another answer answers any anyhow anyone anything
  anyway anywhere apart apparently appreciate appreciated approximately are area areas arent around
  as asap aside ask asking assume assuming at ate average aware away awful aye back bad bank barely
  based basically basis be bearing because been before beforehand behind being believe below benefit
  besides best better between big bigger biggest bill billed billing bills bit bits blimey bloody
  blow bookkeeping books both bother bottom break break-even breakdown breaking brief brilliant
  bring bringing brings broadly brought budge bunch busiest business busy but by bye calculate
  calculated call calls came can cant careful cash cause caused causes causing certain certainly
  change changed changes changing charge charged charges charging chase chased chases chasing cheap
  cheaper cheapest check checked cheers chiefly clarify clear cleared clearly client clients close
  closer combined come comes comfortable coming company compare compared compares comparing
  comparison complete completely computer concerned confident confirm consider considering contact
  contribute contributed contributes contributing contribution contributions convenient cool correct
  correcting correction corrections cost costing costly costs could couldnt couldve count counted
  counting counts couple cover covered covering covers crazy crikey curiosity curious current
  currently customer customers cut cutting daft damn data date days deal dear decent decrease
  decreased definitely describe detail details device did didnt difference different do doc docs
  document documents does doesnt doing done dont double doubled doubles down downhill drag dragged
  dragging drain drive driven drives driving drop dropped dropping drops drove due dunno during each
  earlier earn earned earner earners earning earnings earns easier easily easy eat eaten eating eats
  effective effectively eight eighteen eighty either eleven else elsewhere em email emails end ended
  ending enough enquire entire entirely equal er erm error errors especially essentially even
  eventually ever every everybody everyone everyones everything everywhere evidence exact exactly
  except exclude excluded excluding existing expect expected expecting expensive explain extra fair
  fairly fall fallen falling fancy far fare fared fast faster fastest fee feel feeling feels fees
  feet fell felt few fewer fewest fifteen fifty figure figured figures final finally finding fine
  finish firm first firstly five fix fixed fixing flipping for forget forgot fortunately forty found
  four fourteen frankly friday friend friends from front full fully further gain gap gaps gave
  general generally generate generated generates genuinely get gets getting gist give given gives
  giving glad glance go goes going gone gonna good gosh got gotta gotten grand grateful great gross
  group grow growing grown guess guessing guide had haha half half-year halve halved halves halving
  handful handy hang happen happened happening happens happy hard harder hardest hardly has hasnt
  have havent having headline hearing heavier heaviest heavy hell hello help helped helper helping
  her here hers hey hi high higher highest his hit hiya hog hogged hogging hold honestly hoped
  hopefully hoping horrible hour hourly hours how however hows hrs huge hundred i id idea ideally if
  ignore ignoring ill im imagine imagining importantly improve improved improving in inclined
  include included includes including income incomplete increase increased increases increasing
  indeed informed initially inside instead intend interested interesting into invoice invoices is
  isnt it itll its itself ive job jobs just keep keeping keeps kept kind kindly kinds knackered knew
  knock knocked knocking know knowing labour largely last lastly late lately later latest least
  leave leaves leaving left leftover less lesser let lets level light lighter lightest like likely
  likewise list listed listing literally little load loads logged lol long longer longest look
  looked looking looks lose loser losers loses losing loss loss-making losses lost lot lots lovely
  low lower lowest lucky mad made madness main mainly major majority make makers makes making
  managing many margin margins mate matter may maybe me mean meaning means meant meanwhile measure
  measured measures measuring median mention mentioned merely might mind mine minimum minus minute
  minutes mirror mirrors missed missing mistake mistakes mix moment monday money month monthly
  months more morning most mostly mount much must my myself nah name names nearly necessarily
  necessary need needed needing needs negative net never nice nightmare nine nineteen ninety no
  nobody none nope normal normally not note nothing noticing novembers now nowt number numbers
  obvious obviously occasionally octobers odd of off often oh ok okay old on once one one-off ones
  only onto ooh oops open or order ordered original other others otherwise our ours ourselves out
  outside over overall overview own owt package paid pair pal paperwork part particular particularly
  partly parts past pay paying payroll payrolls pays pence per percent percentage perfect perform
  performance performed performing perhaps period phone picture piece pieces placed plain please
  pleased plenty pls plus plz point poor poorest poorly portion position positive possible possibly
  pound pounds practice precise precisely presently presumably presume pretty previous previously
  price priced prices pricey priciest pricing probably profit profitability profitable profitably
  profits prompt promptly proper properly proportion provide pull pulling purely put puts putting
  quarter quick quicker quickly quid quite range rank ranked ranking rarely rate rates rather ratio
  reach reached reaches reaching read reading real realise realised really reason reasonable
  reasonably reasons rec recall receipt receipts receive recent recently reckon reconcile reconciled
  reconciliation reconciliations reconciling record recorded recording records recs red reduce
  reduced refer reference refresh regard regarding regardless regular related relative relatively
  reliability reliable rely remaining remember remind reminds report reported respectively rest
  result results return returned returns revenue rework right righto rise risen rising rose rough
  roughly round rubbish rule rules run rundown running said same satisfied saturday save saved saves
  saving savings say saying says scrap scrapped scrapping sec second secondly see seem seemed seems
  seen separate separately serious seriously serve service services set seven seventy several shall
  shape share shattered shift short shorter shortest shortfall shot should shouldve show showing
  shown shows shrink shrunk side significant silly similar similarly simple simply since single six
  sixteen sixty size slice slightly slip slipped slow slower slowest small smaller smallest snapshot
  so soak soaked solid some somebodys somehow someone something sometimes somewhat somewhere soon
  sorry sort sorted sorts sounded sounds source sources specific specifically spend spending spends
  spent split splits squarely stack staff stand standard standing start started starting state stay
  stayed steady still stood stop stopped stopping straight stuff such suck sucked sucking suggest
  sum summarise summarize summary sums sunday super suppose supposedly supposing sure surely
  surprised surprising swallow swallowed ta table take taken takes taking talk talking tally task
  tasks tax technically tell telling ten tend terms terrible than thank thankful thanks that thatd
  thatll thats the their theirs them themselves then there therefore therell theres these they theyd
  theyll theyre theyve thing things think thinking thinnest third thirteen thirty this tho
  thoroughly those though thought thousand three three-month threshold through thursday tidy til
  till time times tired to together told tonight too took top total totalled totally totals touch
  tough towards tracked trend trends tricky tried tries triple trouble true truly trust truth try
  trying tuesday turn turned turning twelve twenty twice two type types typical typically ugh uh um
  unallocated unassigned under understand understood unfortunately unhappy unit unknown unless
  unplaced unprofitable unsure until up ups us use used useful uses using usual usually value
  various versus very via view vs wait want wanted wanting wants warranted was wasnt wasted wasting
  way ways we wednesday weight weird well went were werent weve what what-if what-ifs whatever
  whatll whats whatsoever when where whereas wheres whether which whichever while whilst who whole
  whom whoops whos whose why whys will wins wise with within without wonder wondered wondering wont
  work worked working works world worried worries worry worrying worse worst worth would wouldnt
  wouldve wow wrong yeah year yearly years yep yer yes yet you youd youll your youre yours yourself
  youve yup zero`.split(/\s+/),
);

/**
 * Everyday words that are nobody's name but may change what is asked: "can we justify it" is not
 * "what is it". The rules make nothing of a question that turns on one of these.
 */
const EVERYDAY = new Set(
  `absence absent accept according advise afford agree agreed allowed alter alternatively among
  annual anybody anybodys anyones appear appears approach argument arrive arrived asked asks assign
  assigned aswell attached automated available awkward balance bear beat become becomes begin behave
  belong belongs beside bet blame blank blanks board booked breaks broken bump busier called carried
  carries carry carrying case cent chance checks cheeky chunk closed coincidence compile complaint
  confidence considered consumed control convinced copied corrective cos creeping crept damage dare
  dealt dearer dearest december decide define dictating diff differently direction disappear dodgy
  doubt drags easiest effect efficient effort enter entered entering entries entry equivalent
  estimate evening everybodys everythings explains export face fact failing falls fault fill filled
  filling fills firms flat floating forever forgive forgotten form former forth forward furthest
  generous gentler grew growth guesswork hand hands hate healthier healthy hear heard hide hiding
  himself holding honest hope hopeless ideas identical improvement inflating information january
  judge jumped justify killing lacking landed largest latter lay lead learn letting lie lift likes
  line lines lists longs loose love lying manage match matched matters memory mess messing min mins
  miss mo moan moaning moved movement moves moving narrow near nearer nearest neither new news
  nicely nil nobodys norm notice occupied offered opened opinion options ought output outstanding
  overrun page pain pattern people peoples pick picked place plan pointless points practical present
  presented presenting pretend priority problem problems produce promised propose prove provided
  provisional pulled purpose push pushed pushing quality quantify quantity query question questions
  quickest quiet quieter quietly raise raised ran rang reads realistically recommend recoup refuse
  remain remains remedy reminder remove repeat require required respectable restrict retain review
  reviewed revised rid rounding route row runs safe sat saw scope screen seeing sees self sense
  sensible settle settled sharp sharpen shave sheet shifted shouting sick sink sit sits sitting sold
  someones sorting sound spare speak speed spread stands starters stays step steps stick stops story
  strange struggle struggling suggestion suggestions supposed suspicious tackle takings tells term
  test testing thinks thoughts throw tidier today tomorrow touched treat trending typed typing undo
  unsorted untouched update updated upon upset useless vanish variance version waited waiting walk
  warn washing waste watch watching weak weaker weekend weekends weekly whatd whenever whoever wide
  willing wish withdraw wording wrote yesterday yield`.split(/\s+/),
);

/** The first word of `text` that is neither ordinary nor accepted by `known`. */
export function strangeWord(text: string, known: (word: string) => boolean): string | null {
  for (const word of text.split(/[^\p{L}'-]+/u)) {
    if (word.length < 2 || ORDINARY.has(word) || known(word)) continue;
    return word;
  }
  return null;
}

export const isOrdinary = (word: string): boolean => ORDINARY.has(word);

export const isEveryday = (word: string): boolean => EVERYDAY.has(word);
