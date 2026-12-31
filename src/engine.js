/* Moving the Goalposts: rules engine. One turn is one year. Money is held in £ thousands and shown in pounds.
   The game is a generator: it yields a decision request whenever a player must choose,
   and 'show' events when a human player should see a card. The same code runs the online game and the simulation. */
(function (root) {
"use strict";

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ------------------------------------------------------------------ real figures (£ thousands)
// Home Office fees from 8 April 2026 (applications made in the UK), as tabled by Free Movement, 19 March 2026.
const FEES = { graduate: 0.937, swUpTo3: 0.943, flrOther: 1.407, ilr: 3.226, natz: 1.839, natzChild: 1.000, adminReview: 0.080 };
// natz is £1,709 plus the £130 ceremony; a child registers for £1,000 from 8 April 2026 and has no ceremony (Free Movement, 19 March and 7 May 2026)
// Immigration health surcharge per person per year (from 6 February 2024).
const IHS = { standard: 1.035, student: 0.776 };
// Tribunal fee for an appeal with a hearing in the First-tier Tribunal: £144 (£82 on the papers). gov.uk/immigration-asylum-tribunal, read 16 December 2026.
const TRIBUNAL = 0.144;
// Priority service: £500 (Home Office fees table, 8 October 2026).
const PRIORITY = 0.5;
// Lawyers' fees including VAT. Game estimates based on prices firms publish (spouse £850 to £2,500 + VAT; ILR £950 to £6,500 + VAT;
// tribunal appeal £1,800 to £4,000 + VAT plus counsel; JR permission £1,500 to £4,000 plus counsel) and the 2025 guideline hourly rates
// (£139 to £566). A family adds half again to an application.
const LAWYER_FEES = { Cheap: { app: 1.2, review: 0.6, appeal: 3, jr: 6, coa: 12 }, Expensive: { app: 4, review: 1.8, appeal: 7.5, jr: 18, coa: 30 }, AI: { app: 0, review: 0, appeal: 0, jr: 0, coa: 0 } };
// Court fees (estimates) and the Home Office's costs if you lose (estimates): JR refused permission on the papers about £1,000
// (acknowledgment of service costs); Court of Appeal "tens of thousands". A JR lost after a full hearing (about £10,000) is no longer in the game.
// Court fees checked 16 December 2026: Upper Tribunal judicial review £179 to apply, £897 if it goes to a full hearing
// (gov.uk "Apply for a judicial review in an immigration or asylum case"); Court of Appeal £663 for permission plus £1,504 (EX50A, July 2026).
const JR_COURT = 0.179, JR_HEARING = 0.897, JR_ADVERSE_PERM = 1, JR_ADVERSE_FULL = 10, COA_COURT = 2.167, COA_ADVERSE = 25;
const ANNUAL_RISE = 0.065; // "most fees increasing by 6 or 7%" (April 2026)

// ------------------------------------------------------------------ routes
const S = (name, wait, x) => Object.assign({ name, wait }, x || {});
// Yearly savings by route: official median earnings, less Income Tax and National Insurance, and about a tenth of the
// rest saved (ONS household saving ratio 7.9%, July to September 2026), to the nearest £500. Sources: Real figures, "Earnings and savings".
// Skilled Worker £51,600; Global Talent £45,500; partner £21,200 plus a British partner on £29,000; private life £19,619; graduate £21,000; refugee £13,000.
const FAMILY_SAVE = 1.3; // a second earner: 52% of Skilled Workers' dependants have PAYE earnings, median £26,500 or more
const ROUTES = {
  sw: { name: "Skilled Worker", start: 3, income: 4, challenge: "review", sponsored: true,
    blurb: "Sponsored by your employer. Five years to settlement, then citizenship a year later.",
    stages: [S("Extension", 2, { fee: FEES.swUpTo3, ihs: 2 }), S("Settlement", 1, { fee: FEES.ilr, settle: 1 }), S("Citizenship", 0, { fee: FEES.natz, cit: 1 })] },
  spouse: { name: "Partner of a British citizen", start: 3, income: 3.5, challenge: "appeal", finreq: true, famPay: 3, famWho: "your two children",
    blurb: "Two grants of 30 months, then settlement. Meet the £29,000 income requirement each time: in the game, £5,000 in hand.",
    stages: [S("Extension", 2, { fee: FEES.flrOther, ihs: 2.5, finreq: 1 }), S("Settlement", 1, { fee: FEES.ilr, settle: 1, finreq: 1 }), S("Citizenship", 0, { fee: FEES.natz, cit: 1 })] },
  student: { name: "Student", start: 5, income: 1, solo: true, challenge: "review",
    blurb: "A one-year master’s. Then go home like most students, take an 18-month Graduate visa, or switch to Skilled Worker if an employer will sponsor you. Your five years to settlement start when you switch. You come alone.",
    stages: [S("Graduate visa", 1, { fee: FEES.graduate, ihs: 1.5, graduate: 1 }), S("Switch to Skilled Worker", 1, { fee: FEES.swUpTo3, ihs: 3, switchWork: 1, sponsor: 1 }), S("Extension", 2, { fee: FEES.swUpTo3, ihs: 2 }), S("Settlement", 1, { fee: FEES.ilr, settle: 1 }), S("Citizenship", 0, { fee: FEES.natz, cit: 1 })] },
  gt: { name: "Global Talent", start: 5, income: 3.5, challenge: "review", talent: true,
    blurb: "Endorsed as an exceptional talent. No sponsor, settlement after three years. Most rule changes pass you by.",
    stages: [S("Settlement", 2, { fee: FEES.ilr, settle: 1 }), S("Citizenship", 0, { fee: FEES.natz, cit: 1 })] },
  asylum: { name: "Asylum", start: 0, income: 0, challenge: "appeal", legalAid: true,
    blurb: "You have claimed asylum. Now you wait, and you cannot work: after a year you may ask, but only for degree-level jobs. Refugees get 30 months at a time, then a review. Many arrive traumatised: you start with 9 Sanity, not 10.",
    stages: [S("Decision", 0, { asylum: 1, free: 1 }), S("Safe return review", 1, { review: 1, free: 1 }), S("Settlement", 2, { settle: 1, free: 1 }), S("Citizenship", 0, { fee: FEES.natz, cit: 1 })] },
  private: { name: "Private Life (10-year route)", start: 1, income: 2, solo: true, challenge: "appeal", waiver: true,
    blurb: "Ten years: four grants of 30 months, each with a full fee and surcharge. Then settlement, then citizenship.",
    stages: [S("Extension 1", 2, { fee: FEES.flrOther, ihs: 2.5, ext: 1 }), S("Extension 2", 1, { fee: FEES.flrOther, ihs: 2.5, ext: 1 }), S("Extension 3", 2, { fee: FEES.flrOther, ihs: 2.5, ext: 1 }),
             S("Settlement", 1, { fee: FEES.ilr, settle: 1 }), S("Citizenship", 0, { fee: FEES.natz, cit: 1 })] },
};

// ------------------------------------------------------------------ lawyers
const L = (type, flavour, x) => Object.assign({ type, flavour }, x || {});
const LAWYERS_CHEAP = [
  L("Excellent", "Legal aid firm. Wildly overstretched. Brilliant."), L("Excellent", "Newly qualified, furious about injustice, reads everything."),
  L("Overworked", "340 open files and a broken printer."), L("Overworked", "Sole practitioner. Replies at 2am."),
  L("Excellent", "Thirty years of legal aid. Has seen every trick the Home Office has."), L("Excellent", "High-street firm. Answers the phone."),
  L("Overworked", "Brilliant, on sixty cases at once."),
  L("Out of their depth", "Usually does conveyancing. Said yes anyway."),
];
const LAWYERS_EXPENSIVE = [
  L("Excellent", "Worth every penny. Probably."), L("Excellent", "Knows the Rules better than the Home Office does."), L("Excellent", "Wrote the textbook."),
  L("Excellent", "Has never lost a case they agreed to take.", {}),
  L("Overworked", "Excellent, in theory. You have met the trainee."), L("Overworked", "Bills by the six-minute unit for every unanswered email."),
  L("Excellent", "Answers your emails within the hour."),
  L("Out of their depth", "A commercial firm that “also does immigration”."),
];
const LAWYER_EFFECT = {
  Excellent: "+1 to every review, appeal and judicial review roll. Quietly fixes paperwork refusals before they happen.",
  Overworked: "No modifier. The first time you draw a Delay card, lose 1 extra Sanity: nobody answers your emails.",
  "Out of their depth": "−1 to every review, appeal and judicial review roll.",
};
LAWYER_EFFECT.Chatbot = "No fees. Roll 1 on an application: Refused. At hearings −1, and on 1 or 2 it cites a case that does not exist. After a refusal you can hire a lawyer.";
const CHATBOT = { pile: "AI", type: "Chatbot", flavour: "Confident, polite and awake at 3am. Not a lawyer." };
const CHATBOT_HOW = "No lawyer’s fees. It fills in your forms and drafts your letters at once. It can make mistakes, and it cannot represent you at a hearing. You can hire a lawyer after a refusal.";
const isBot = p => !!(p.lawyer && p.lawyer.pile === "AI");
const lawyerEffectText = l => LAWYER_EFFECT[l.type];
// a stage name as it reads after "apply for"
const applyName = n => n === "Graduate visa" ? "a Graduate visa" : n === "Switch to Skilled Worker" ? "Skilled Worker" : n;

// ------------------------------------------------------------------ cards
const C = (id, kind, title, text, extra) => Object.assign({ id, kind, title, text }, extra || {});
const HOME_OFFICE = [
  C("g_quick", "Granted", "Granted", "Nobody can explain why this one was quick. +1 Sanity.", { sanity: 1 }),
  C("g_plain1", "Granted", "Granted", "Move to your next stage."),
  C("g_plain2", "Granted", "Granted", "Move to your next stage."),
  C("g_misspelt", "Granted", "Granted, misspelt", "Your name is misspelt on your status. Lose £500 and 1 Sanity getting it corrected.", { money: -0.5, sanity: -1 }),
  C("g_eventually", "Granted", "Granted, eventually", "After eleven months. Lose 1 Sanity.", { sanity: -1 }),
  C("g_someone", "Granted", "Granted, to someone", "The letter is addressed to another person, but the grant is yours."),
  C("g_shorter", "Granted", "Granted, but shorter", "For less time than you paid for. Add one extra wait year before your next stage.", { extraWait: 1 }),
  C("g_mp", "Granted", "Granted, and your MP hears back", "The day after your grant, your MP gets a reply: your application is being considered.", {}),
  C("g_nrpf", "Granted", "Granted", "With a condition of no recourse to public funds. You weren’t planning to claim any."),
  C("g_biometrics", "Granted", "Granted", "Your biometrics have been “reused”. Nobody tells you what that means."),
  C("g_ai_lowrisk", "Granted", "Granted: flagged low risk", "A new triage tool marked you “low risk”. Nobody can say why, and nobody asks."),
  C("r_evidence", "Refused", "Refused: insufficient evidence", "The evidence is in your bundle, on page 3.", { paperwork: 1 }),
  C("r_wrongrules", "Refused", "Refused: wrong Rules", "The caseworker applied a version of the Rules from two years ago."),
  C("r_question", "Refused", "Refused: unanswered question", "You did not answer a question that is not on the form.", { paperwork: 1 }),
  C("r_format", "Refused", "Refused: format", "The caseworker could not open your PDF.", { paperwork: 1 }),
  C("r_identity", "Refused", "Refused: identity", "The refusal letter gives another applicant’s name and nationality."),
  C("r_genuine", "Refused", "Refused: not genuine", "Your relationship is “not genuine” because you met online. (Everyone else: your reasons are “not credible”.)"),
  C("r_nhs", "Refused", "Refused: suitability", "An NHS invoice you were never sent."),
  C("r_stamp", "Refused", "Refused: format", "Your online bank statements had no bank stamp on every page. The caseworker could have asked for them. They didn’t.", { paperwork: 1 }),
  C("r_ai_summary", "Refused", "Refused: the summary said so", "An AI summary of your interview gave the wrong country. Nobody read the transcript. (Everyone else: the summary was of your bank statements.)"),
  C("r_email", "Refused", "Refused: four months ago", "The email went to an inbox only your old adviser can open. That counts. It is too late for a review or appeal: judicial review, or reapply.", { noChallenge: true, late: 1 }),
  C("d_straight", "Delay", "Delayed: not straightforward", "Your application “is not straightforward”. Lose 1 Sanity. Draw again next year.", { sanity: -1, turns: 1 }),
  C("d_security", "Delay", "Delayed: security checks", "Lose 1 Sanity. Draw again next year.", { sanity: -1, turns: 1 }),
  C("d_passport", "Delay", "Delayed: they have your passport", "Lose 1 Sanity. Draw again next year. Until you are decided, if you draw Family funeral abroad you cannot go.", { sanity: -1, turns: 1, passport: 1 }),
  C("d_biometrics", "Delay", "Delayed: biometrics offline", "The system was offline at your appointment. Rebook: lose £300 and 1 Sanity. Draw again next year.", { money: -0.3, sanity: -1, turns: 1 }),
  C("d_standard", "Delay", "Delayed: service standard", "“We aim to decide within 8 weeks.” Draw again in two years.", { turns: 2 }),
  C("d_rfe", "Delay", "Delayed: request for evidence", "It went to your spam folder. Draw again next year. If your lawyer is Overworked or Out of their depth, you are Refused instead (reveal them).", { turns: 1, rfe: 1 }),
  C("d_newsystem", "Delay", "Delayed: the new system", "Your case is being migrated to a new AI-assisted caseworking platform. Draw again in two years.", { turns: 2 }),
  C("l_examined", "Lawyer", "Your file is examined closely", "Reveal your lawyer and apply any “when revealed” effect. Excellent: Granted. Anything else: draw again."),
  C("l_interview", "Lawyer", "Interview at the Home Office", "Reveal your lawyer. Excellent or Overworked: Granted. Out of their depth: Refused."),
  C("l_citations", "Lawyer", "The caseworker checks your citations", "Reveal your lawyer. Out of their depth: one of the cases they cited does not exist. Refused, and your lawyer is referred to their regulator. Excellent or Overworked: every case is real. Granted."),
];

const LIFE = [
  C("good_guardian", "Good", "A journalist at the Guardian", "Your lawyer knows one. Keep this card. Use once: re-roll any review, appeal or judicial review roll.", { keep: 1 }),
  C("good_mail", "Good", "A journalist at the Daily Mail", "Your lawyer knows one. Even better. Keep this card. Use once: cancel any Refused card. You are Granted.", { keep: 1 }),
  C("good_mp", "Good", "A brilliant MP’s caseworker", "They write to the Home Office for you. Four months later the reply says your application is being considered. +1 Sanity: someone listened.", { sanity: 1 }),
  C("bad_riot", "Bad", "Racist riots", "A mob attacks migrants’ homes, as in Ballymena in 2025, and hotels housing asylum seekers, as in England in 2024. Roll: asylum seekers and refugees are caught up on 1 to 3, everyone else on a 1. Caught up: lose £2,000 and 3 Sanity. Otherwise lose 1 Sanity watching it on the news.", {}),
  C("bad_riot_lawyer", "Bad", "Your lawyer is on a list", "A list of immigration lawyers’ offices to attack circulates online, as one did in August 2024. Your lawyer boards up the windows and carries on. Lose 1 Sanity.", { sanity: -1 }),
  C("good_probono", "Good", "A pro bono barrister", "Keep this card. Your next appeal or judicial review costs nothing in lawyers’ fees and gets +2.", { keep: 1 }),
  C("good_guidance", "Good", "The guidance says the opposite", "You find Home Office guidance contradicting your refusal letter. Keep: +2 to one review, appeal or judicial review roll.", { keep: 1 }),
  C("good_fm", "Good", "A Free Movement article", "It describes your exact problem. +1 Sanity. Keep: +1 to one roll.", { keep: 1, sanity: 1 }),
  C("good_pal", "Good", "A pre-action letter", "Keep this card. After a refusal, pay £1,000 and roll: 3 or more, you are Granted.", { keep: 1 }),
  C("good_promotion", "Good", "Promotion", "Gain £5,000.", { money: 5 }),
  C("good_fundraise", "Good", "Your community fundraises", "Gain £3,000 and 1 Sanity.", { money: 3, sanity: 1 }),
  C("good_quiet", "Good", "A quiet year", "Nothing happens. +1 Sanity.", { sanity: 1 }),
  C("good_employer", "Good", "Your employer pays your fees", "Keep this card. Skilled Workers, switched Students and Global Talent: your next Home Office fee and surcharge are paid for you. Everyone else: gain £1,000.", { keep: 1 }),
  C("good_charity", "Good", "A charity covers your fee", "Keep this card. Your next Home Office fee is paid by a charity (not the surcharge).", { keep: 1 }),
  C("good_payrise", "Good", "A pay rise over £50,271", "Skilled Workers and switched Students: if “Earned settlement” has added years to your route, remove them. Everyone else: gain £3,000.", {}),
  C("good_lifetest", "Good", "You pass the Life in the UK test", "First time. You now know the height of a building you will never visit. +1 Sanity.", { sanity: 1 }),
  C("good_neighbours", "Good", "Your neighbours write letters", "Forty of them, saying what a good neighbour you are. Keep: +1 to one review, appeal or judicial review roll.", { keep: 1 }),
  C("bad_gp", "Bad", "Your GP surgery asks for your passport", "To register. It doesn’t have to. Lose 1 Sanity.", { sanity: -1 }),
  C("bad_dvla", "Bad", "The DVLA revokes your driving licence", "A status check went wrong. Lose £500 and 1 Sanity getting it back.", { money: -0.5, sanity: -1 }),
  C("bad_anygood", "Bad", "Is your lawyer any good?", "Reveal your lawyer. Out of their depth or Overworked: lose £1,000 and 2 Sanity sorting out the mess. Excellent: you misread an email."),
  C("bad_closes", "Bad", "Your lawyer’s firm closes overnight", "Discard your lawyer without revealing it. Draw a new one from the Cheap pile."),
  C("bad_portal", "Bad", "Payment portal crash", "It took your money twice. Lose £1,000 now. Get it back at the start of the year after next."),
  C("bad_biometrics", "Bad", "Biometrics appointment", "The nearest slot is 200 miles away. Lose £300 and 1 Sanity.", { money: -0.3, sanity: -1 }),
  C("bad_priority", "Bad", "Priority service sold out", "At 9:04am. You cannot pay for Priority on your next application."),
  C("bad_sponsor", "Bad", "Your employer lost its sponsor licence", "Skilled Worker (and switched Student): you have to find a new sponsor. Miss your next Income and pay £1,000, or your leave expires. Everyone else: lose 1 Sanity reading about it."),
  C("bad_rent", "Bad", "Right to rent check failed", "Your landlord won’t renew. Lose £2,000 moving and 1 Sanity.", { money: -2, sanity: -1 }),
  C("bad_bank", "Bad", "Your bank closes your account", "After an immigration status check. Lose 1 Sanity and miss your next Income.", { sanity: -1, noIncome: 1 }),
  C("bad_3c", "Bad", "Leave you didn’t know you had", "Your application was pending and your leave carried on. Your employer dismissed you anyway. Miss your next Income.", { noIncome: 1 }),
  C("bad_evisa", "Bad", "Your eVisa won’t load", "At the airport. Lose 2 Sanity.", { sanity: -2 }),
  C("bad_evisa_photo", "Bad", "Your eVisa shows someone else", "Your employer’s right to work check shows another person’s photo. Lose 1 Sanity and miss your next Income while it is fixed.", { sanity: -1, noIncome: 1 }),
  C("bad_funeral", "Bad", "Family funeral abroad", "Go: lose £1,500, then roll; on a 1 you exceed the absence limit and add 2 wait years before Settlement. Stay: lose 3 Sanity."),
  C("bad_oldaddress", "Bad", "A letter to your old address", "The Home Office wrote to where you lived three years ago. Your next application costs £1,000 more."),
  C("bad_ets", "Bad", "Accused of cheating", "Your English test provider’s voice software says someone else sat your speaking test. The Home Office cancels your leave for deception and will not show you the evidence. It did this to more than 40,000 people after 2014. Leave the UK, or make a human rights claim and appeal to prove you did not cheat.", {}),
  C("bad_col", "Bad", "Cost of living", "Lose £2,000.", { money: -2 }),
  C("bad_referred", "Bad", "Is it your lawyer?", "A tribunal finds made-up cases in grounds drafted with a chatbot nobody checked, and refers the firm to its regulator. Reveal your lawyer. Out of their depth: it was your firm. Draw a new lawyer from the Cheap pile and lose 1 Sanity. Anyone else: not yours. +1 Sanity from relief.", {}),
  C("bad_nrpf", "Bad", "You lose your job", "No recourse to public funds, so no Universal Credit. Lose £3,000 and 1 Sanity. Asylum seekers: you could not work anyway; lose 1 Sanity.", {}),
  C("bad_legalaid", "Bad", "Legal aid desert", "Asylum: your legal aid firm stops doing asylum work. Draw a new lawyer from the Cheap pile. Everyone else: your lawyer raises their fees; lose £500.", {}),
  C("ch_ai_lawyer", "Choice", "Your lawyer’s cut-price quote", "Your lawyer offers a lower quote: a trainee will draft your next grounds with a free chatbot.", {
    options: [["Take the lower quote (save £1,000)", "Gain £1,000. The chatbot sounds very sure of itself."],
              ["Insist on a human", "Nothing changes."]] }),
  C("ch_chatbot", "Choice", "You ask a chatbot", "It offers to fill in your next application form for you.", {
    options: [["Use it, and check its answers", "Your next lawyer’s fee is waived. When you apply, roll: on a 1 or 2 you are Refused (it answered a question about someone else)."],
              ["Fill it in yourself", "Lose 1 Sanity."]] }),
  C("ch_court", "Choice", "A summons from the magistrates", "A minor driving offence. Plead guilty by post and it is a small fine. Under earned settlement, a conviction of any kind means you can never settle.", {
    options: [["Plead guilty by post (£300)", "A £300 fine and a conviction: you can never settle on this route."], ["Plead not guilty (£1,500)", "A lawyer and a day in court. Roll 4 or more: not guilty. Otherwise you are convicted, fined £600 and barred from settling all the same."]] }),
  C("ch_overtime", "Choice", "Overtime available", "Your manager asks who wants extra shifts.", {
    options: [["Work it", "Gain £3,000. Lose 1 Sanity."], ["Rest", "+1 Sanity."]] }),
  C("ch_agent", "Choice", "A “guaranteed visa” consultant messages you", "On WhatsApp: “Visa expert. 100% guaranteed approval. Contacts inside the Home Office.”", {
    options: [["Pay them £2,000", "They promise your next application will be granted. Lose 1 Sanity."], ["Ignore them", "Nothing changes."]] }),
];

// Offers to leave the UK, made to people on routes they could leave. Players choose; computer players accept at LEAVE_RATE.
// Not made to asylum seekers and refugees (nowhere safe to go) or on the Private Life route (home is here).
const LV = (id, title, text, x) => Object.assign({ id, kind: "Choice", title, text, stay: 0, goDetail: "Leave the UK. The game ends, on your terms." }, x || {});
const LEAVE_OFFERS = [
  LV("lv_toronto", "A job in Toronto", "The pay is better. The winters are worse. They have asked if you can start in March."),
  LV("lv_berlin", "A recruiter in Berlin", "The company will do your visa paperwork for you. All of it. You ask them to say that again."),
  LV("lv_cafe", "Your cousin’s café", "It is by the sea and it needs a manager. Nobody there has ever asked for your biometrics."),
  LV("lv_february", "It is February", "Dark at four. The boiler has gone. At home it is 28 degrees and your friends keep sending photographs."),
  LV("lv_parent", "Your mother has had a fall", "She needs someone nearby. You looked up the rules for bringing her here. Then you looked up flights.", { stay: -1 }),
  LV("lv_friend", "Your best friend moves to Sydney", "They have a spare room, a barbecue and no idea what a certificate of sponsorship is."),
  LV("lv_home", "Everyone is homesick", "The children have started asking which country is the real one.", { stay: -1, family: 1 }),
  LV("lv_partner", "Your partner has been doing sums", "They have added up the fees, looked at a map, and asked what your country is like in spring.", { spouse: 1 }),
];
// Tuned so that, under the old rules, computer players end up roughly where the official figures put people who came in 2015.
// Nobody records why people leave: these are game estimates.
const LEAVE_OFFER_CHANCE = 0.35, LEAVE_GAP = 2;
const LEAVE_RATE = { sw: 0.4, student: 0.4, spouse: 0.14, gt: 0.2 }, GO_HOME_RATE = 0.85;

// Hearing decks: one card is drawn whenever you challenge a refusal. mod = change to your roll, delay = extra years.
const H = (id, title, text, x) => Object.assign({ id, kind: "Hearing", title, text }, x || {});
const HEARINGS = {
  appeal: [
    H("h_bundle", "The judge has read the bundle", "+2 to your roll.", { mod: 2 }),
    H("h_po", "The presenting officer didn’t turn up", "The judge goes ahead without them. Nobody defends the refusal letter. +1 to your roll.", { mod: 1 }),
    H("h_listed", "Your appeal is listed in 14 months", "The appeal takes another year.", { delay: 1 }),
    H("h_interp", "The interpreter speaks another dialect", "−1 to your roll.", { mod: -1 }),
    H("h_withdrawn", "Withdrawn the day before the hearing", "The Home Office withdraws its decision and will make a new one. Lose 1 Sanity for all the preparation, then draw a Home Office card.", { redecide: 1, sanity: -1 }),
    H("h_concede", "The presenting officer concedes", "They read the file at the door. You win without rolling.", { win: 1 }),
    H("h_link", "The video link fails", "Twice. Adjourned: the appeal takes another year. Lose 1 Sanity.", { delay: 1, sanity: -1 }),
    H("h_issue", "The judge decides a point nobody argued", "−2 to your roll.", { mod: -2 }),
    H("h_hoappeal", "The Home Office appeals", "If you win, the Home Office gets permission to appeal to the Upper Tribunal. That takes another year, and on a 1 or 2 it wins.", { hoAppeal: 1 }),
    H("h_forgot", "The Home Office forgets to appeal", "It finds out it lost when your lawyer asks where your visa is. Roll as normal. If you win, it takes another year to reach you.", { forgot: 1 }),
    H("h_facebook", "All 4,000 pages of your Facebook", "The judge would like to know which ones matter. Excellent lawyer: +1 to your roll. Anyone else, or no lawyer: −1.", { facebook: 1 }), // asylum appeals only
    H("h_plain", "An ordinary hearing", "The judge listens. Roll as normal."),
  ],
  review: [
    H("h_arqueue", "Administrative review queue", "Reviews are taking over 12 months. The review takes another year.", { delay: 1 }),
    H("h_colleague", "The reviewer sits next to the caseworker", "They agree with each other. −1 to your roll.", { mod: -1 }),
    H("h_maintained", "Decision maintained", "The reviewer ticks the box. You lose without rolling.", { lose: 1 }),
    H("h_obvious", "The mistake is obvious", "Even to the Home Office. +2 to your roll.", { mod: 2 }),
    H("h_ar_plain", "A review", "Roll as normal."),
  ],
  jr: [
    H("h_settle", "The Home Office settles", "The day before its deadline. It agrees to make a new decision: you reapply free next year.", { reconsider: 1 }),
    H("h_irritated", "An irritated judge", "The judge is not impressed by the Home Office. +1 to your roll.", { mod: 1 }),
    H("h_twom", "“Totally without merit”", "The judge doesn’t think much of your grounds. −2 to your roll.", { mod: -2 }),
    H("h_backlog", "The court is backlogged", "The case takes another year.", { delay: 1 }),
    H("h_secret", "The secret policy", "There was a rule. For nine years, nobody wrote it down. +2 to your roll.", { mod: 2 }),
    H("h_deadlines", "Deadlines are for other people", "The government misses all of them. This time, the judge minds. The case takes another year, and you get £2,000 of your costs back.", { delay: 1, costs: 2 }),
    H("h_jr_plain1", "Listed for hearing", "Roll as normal."),
    H("h_jr_plain2", "Listed for hearing", "Roll as normal."),
  ],
};

// Statement of Changes deck: one card at the start of every year after the first.
// basis: "real" = in force or laid; "announced" = government policy not yet in the Rules; "precedent" = has happened before; "satire".
const RULES = [
  C("rule_earned", "Rule", "Earned settlement: Skilled Workers", "Skilled Workers (and switched Students) not yet settled now need ten years, not five, unless they earn at least £50,271. Roll: 5 or 6, you earn enough, but you get one chance: apply as soon as you can, and if you are refused you wait five more years. Otherwise add 5 years before Settlement. Everyone: if it takes ten years to settle, ten years is not long enough. The game is extended by five years.", { basis: "real" }),
  C("rule_earned2", "Rule", "Earned settlement: refugees and others", "The rest of the scheme arrives. Refugees: 20 years to settle, 30 if they arrived irregularly. Refugees in work can switch to Protection Work and Study and settle ten years after the switch; time already spent as a refugee does not count. Anyone who has ever overstayed: 20 years. Ten-year long residence closes. Partners of British citizens and Global Talent: no change. The game is not extended again. Nobody has the patience to play for 30 years.", { basis: "announced" }),
  C("rule_character", "Rule", "Good character guidance amended", "Anyone who entered the UK illegally will normally be refused citizenship. Asylum players who arrived irregularly (you rolled for this at the start): your Citizenship application will be refused.", { basis: "real" }),
  C("rule_ihs", "Rule", "Health surcharge up by two thirds", "As in 2024. The immigration health surcharge rises by 66% from now on.", { basis: "precedent" }),
  C("rule_fees", "Rule", "Fees increase above inflation", "Every Home Office fee rises by a further 10%.", { basis: "precedent" }),
  C("rule_finreq", "Rule", "Financial requirement increased", "As in 2024, when it went from £18,600 to £29,000. In the game, partners must now have £10,000 in hand when they apply, not £5,000.", { basis: "precedent" }),
  C("rule_english", "Rule", "English at B2 for settlement", "Made in March 2026, for settlement applications from 26 March 2027. Everyone not yet settled, except refugees, must pass a harder English test: pay £300 and lose 1 Sanity. Roll: on a 1 you fail and add 1 wait year before Settlement.", { basis: "real" }),
  C("rule_sponsor", "Rule", "Sponsor licence crackdown", "Each Skilled Worker (and switched Student) rolls: on 1 or 2, your employer loses its licence. Miss your next Income and pay £1,000 for a new job, or your leave expires."),
  C("rule_deleted", "Rule", "A route is accidentally deleted", "A Statement of Changes deletes a route by mistake, as happened to transit visitors in March 2026. It is restored next year. Roll for a route: everyone on it cannot apply this year.", { basis: "real" }),
  C("rule_soc", "Rule", "A Statement of Changes", "Laid on a Thursday afternoon. 400 pages. Every player loses 1 Sanity. So does every lawyer, but they don’t count."),
  C("rule_visit", "Rule", "Visit visas suspended", "Your mother was coming to stay. Her government has annoyed ours. Everyone rolls: on a 1 it is your country. Lose 2 Sanity.", { basis: "real" }),
  C("rule_reshuffle", "Rule", "Ministerial reshuffle", "Roll. 1 to 3: the most recent Rule Change is reversed. 4 to 6: it happens again."),
  C("rule_concession", "Rule", "Concession announced", "For applications made before last Tuesday. Nobody qualifies."),
  C("rule_consult", "Rule", "Consultation launched", "On whether the system is fair and firm. The response will be published in eight months. Nothing happens yet.", {}),
  C("rule_whitepaper", "Rule", "White Paper published", "It promises to restore order and control. Nothing happens yet. Every player loses 1 Sanity.", {}),
  C("rule_tough", "Rule", "The Home Secretary sounds tough", "On the radio. Nothing happens.", {}),
  C("rule_typo", "Rule", "A Statement corrects its own errors", "It fixes the mistakes in the last one and makes three new ones. Nothing happens.", {}),
];

const NEED = {
  "Reporting day": "A 1 means you are detained when you report.",
  "Detained": "1 or 2 and you are removed.",
  "Your pre-action letter": "You need a 5 or 6 for the Home Office to decide now.",
  "Will they decide your claim?": "You need 4 or more for a decision this year. A 1 costs you 1 Sanity.",
  "Your delay letter": "You need a 5 or 6 for the Home Office to agree to decide.",
  "Safe return review": "A 1 means the Home Office says your country is now safe.",
  "The chatbot’s form": "A 1 or 2 means it answered a question about someone else.",
  "The evidence you sent": "You were refused, but you had sent more evidence. You need 4 or more for the caseworker to read it and think again.",
  "The bundle you got ready early": "You were refused, but you got this application ready early. You need 4 or more for the caseworker to read your bundle and think again.",
  "Pre-action letter": "You need 3 or more for the Home Office to withdraw its decision.",
  "Your chatbot-drafted grounds": "A 1 or 2 means they cite a case that does not exist.",
  "The chatbot’s grounds": "A 1 or 2 means they cite a case that does not exist.",
  "The Home Office’s appeal": "A 1 or 2 means your win is set aside.",
  "Do you earn £50,271?": "You need a 5 or 6.",
  "Your employer’s licence": "A 1 or 2 means it is revoked.",
  "Is it your country?": "A 1 means your family can no longer visit.",
  "Days abroad": "A 1 means you have been away too long.",
};
const D = (die, title, text, good, need) => ({ kind: "Roll", die, title, text, good: !!good, need: need || NEED[title] || "" });
const VARIANT = { label: "Standard", years: 10, extendBy: 5, sanity: 10, firstYear: 2027 };

// ------------------------------------------------------------------ game
function Game(opts) {
  this.v = Object.assign({}, VARIANT, opts.overrides || {});
  this.rand = mulberry32(opts.seed != null ? opts.seed : (Math.random() * 2 ** 32) >>> 0);
  this.round = 1; this.feeIdx = 1; this.ihsIdx = 1; this.finreq = 5;
  this.lastRule = null; this.prevRule = null; this.deletedRoute = null;
  this.over = false; this.winner = null; this.endReason = null; this.logLines = [];
  const shuf = a => this.shuffle(a.slice());
  this.decks = {
    cheap: shuf(LAWYERS_CHEAP.map(x => Object.assign({ pile: "Cheap" }, x))),
    expensive: shuf(LAWYERS_EXPENSIVE.map(x => Object.assign({ pile: "Expensive" }, x))),
    ho: shuf(HOME_OFFICE), life: shuf(LIFE), rules: shuf(RULES),
    h_appeal: shuf(HEARINGS.appeal), h_review: shuf(HEARINGS.review), h_jr: shuf(HEARINGS.jr),
  };
  this.discards = { cheap: [], expensive: [], ho: [], life: [], rules: [], h_appeal: [], h_review: [], h_jr: [] };
  const routes = opts.routes || ROUTES;
  this.routes = routes;
  const keys = this.shuffle(Object.keys(routes));
  this.players = opts.players.map((pl, i) => {
    const rk = pl.route || keys[i % keys.length], R = routes[rk], hh = R.solo ? 1 : (pl.household || 1);
    return {
      i, name: pl.name, ai: !!pl.ai, policy: pl.policy || {}, routeKey: rk, route: R, hh, payers: hh > 1 ? (R.famPay || hh) : 1, famWho: R.famWho || "your partner and two children",
      stage: 0, waited: 0, addWait: R.stages.map(() => 0), money: R.start * (hh > 1 ? 1.5 : 1), income: R.income * (hh > 1 && !R.finreq ? FAMILY_SAVE : 1), sanity: R.legalAid ? this.v.sanity - 1 : this.v.sanity,
      lawyer: null, revealed: false, kept: [], pending: null, idle: 0, skip: 0, noIncome: 0, refunds: [],
      refused: false, freeReapply: false, deception: false, noPriority: false, oldAddress: 0, overworkedHit: false,
      jrUsed: false, switched: false, sponsorDue: null, passport: false, aiGrounds: false, chatbot: false, earnedAdd: 0,
      oneBite: false, irregular: false, noCitizenship: false, blocked: false,
      out: false, won: false, hist: [], stats: { paidIHS: 0, applications: 0, refusals: 0, challenges: 0, delays: 0, paid: 0, paidHO: 0, paidLaw: 0, turnsIdle: 0, maxIdleRun: 0, idleRun: 0, startPile: null, lawyerTypes: [], wages: 0 },
    };
  });
  // Earned settlement always arrives, in year 2, 3 or 4, and it adds five years to the game.
  this.earnedRound = 3 + Math.floor(this.rand() * 3);
  this.earnedCard = this.decks.rules.find(c => c.id === "rule_earned");
  this.earned2Round = this.earnedRound + 1 + Math.floor(this.rand() * 2);
  this.earned2Card = this.decks.rules.find(c => c.id === "rule_earned2");
  this.englishCard = this.decks.rules.find(c => c.id === "rule_english");
  this.decks.rules = this.decks.rules.filter(c => c.id !== "rule_earned" && c.id !== "rule_earned2" && c.id !== "rule_english");
  this.gen = this.main();
}
const G = Game.prototype;
G.d6 = function () { return 1 + Math.floor(this.rand() * 6); };
G.shuffle = function (a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(this.rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
G.log = function (p, msg, cls) { this.logLines.push({ round: this.round, who: p ? p.name : null, pi: p ? p.i : null, msg, cls: cls || "" }); };
G.draw = function (deck) {
  if (!this.decks[deck].length) { this.decks[deck] = this.shuffle(this.discards[deck]); this.discards[deck] = []; }
  const c = this.decks[deck].pop();
  if (c && c.id && this.curr) (this.curr.drawn || (this.curr.drawn = [])).push(c.id);
  return c;
};
G.discard = function (deck, c) { if (c && !c.temp) this.discards[deck].push(c); };
G.active = function () { return this.players.filter(p => !p.out); };
G.inPlay = function () { return this.players.filter(p => !p.out && !p.won); };
G.fmt = function (n) { return "£" + Math.round(n * 1000).toLocaleString("en-GB"); };
G.year = function () { return this.v.firstYear + this.round - 1; };
G.stageOf = function (p) { return p.route.stages[p.stage]; };
G.waitNeeded = function (p) { return this.stageOf(p).wait + p.addWait[p.stage]; };
G.settleIdx = function (p) { return p.route.stages.findIndex(s => s.settle); };
// Earned settlement adds five years to a Skilled Worker's wait: their leave runs out first, so they need one more extension.
// The five years are already on Settlement; this inserts the extension and moves the year it takes off Settlement's wait.
G.addEarnedExt = function (p) {
  const si = this.settleIdx(p);
  if (si < 0 || p.stage > si || p.earnedExt || p.pending || p.skip || p.refused) return;
  const st = p.route.stages.slice(), set = st[si];
  const ext = S("Extension (ten-year route)", set.wait, { fee: FEES.swUpTo3, ihs: 3, earnedExt: 1 });
  st.splice(si, 0, ext);
  p.route = Object.assign({}, p.route, { stages: st });
  p.addWait.splice(si, 0, 0);
  p.addWait[si + 1] -= ext.wait + 1;
  p.earnedExt = true;
  this.log(p, "will need one more extension before Settlement.", "bad");
};
// ...and takes it out again if the five years go before that extension is granted
G.dropEarnedExt = function (p) {
  if (!p.earnedExt) return;
  const i = p.route.stages.findIndex(s => s.earnedExt);
  if (i < 0 || p.stage > i || (p.stage === i && (p.pending || p.refused || p.skip))) return;
  const ext = p.route.stages[i], st = p.route.stages.slice(); st.splice(i, 1);
  p.route = Object.assign({}, p.route, { stages: st });
  const aw = p.addWait.splice(i, 1)[0];
  p.addWait[i] += ext.wait + 1 + aw;
  p.earnedExt = false;
};
// Years from now until Settlement would be granted if every application succeeded first time.
// done: this year's step for the player has already happened (so nothing more can happen until next year).
G.yearsToSettle = function (p, done) {
  const si = this.settleIdx(p); if (si < 0 || p.stage > si || p.won) return 0;
  let r = Math.max(0, this.waitNeeded(p) - p.waited) + (done ? 1 : 0);
  for (let i = p.stage + 1; i <= si; i++) r += p.route.stages[i].wait + p.addWait[i] + 1;
  return r;
};
// Move Settlement so that it comes `target` years from now (never earlier than it already would).
G.settleIn = function (p, target, done) {
  const add = Math.max(0, target - this.yearsToSettle(p, done));
  if (add) p.addWait[this.settleIdx(p)] += add;
  return add;
};
G.isSW = function (p) { return (p.routeKey === "sw" || (p.routeKey === "student" && p.switched)) && !p.won && p.stage <= this.settleIdx(p); };
G.lawyerFee = function (p, kind) {
  if (p.route.legalAid && (kind !== "app" || this.stageOf(p).asylum || this.stageOf(p).review)) return 0;
  return LAWYER_FEES[p.lawyer.pile][kind] * (kind === "app" && p.hh > 1 ? 1.5 : 1);
};
// Health surcharge a year for the household: adults at the standard rate, the two children at the reduced rate.
G.ihsPerYear = function (p) { return p.hh > 1 ? (p.payers - 2) * IHS.standard + 2 * IHS.student : IHS.standard; };
// Home Office part of an application: fee x people x annual rises, plus surcharge.
G.hoCost = function (p) {
  const s = this.stageOf(p);
  if (s.free) return { fee: 0, ihs: 0 };
  const fee = this.stageFee(p, s) * this.feeIdx;
  const ihs = (s.ihs || 0) * this.ihsPerYear(p) * this.ihsIdx;
  return { fee, ihs };
};
G.appCost = function (p, pri) {
  const s = this.stageOf(p);
  if (p.freeReapply) return { total: 0, ho: 0, law: 0, fee: 0, ihs: 0, extra: 0, note: "free reapplication" };
  let { fee, ihs } = this.hoCost(p);
  let note = [];
  if (p.route.waiver && s.ext && p.money < fee + ihs) { note.push("fee waiver"); fee = 0; ihs = 0; }
  if (this.hasKept(p, "good_employer") && (this.isSW(p) || p.routeKey === "gt") && fee + ihs > 0) { note.push("employer pays"); fee = 0; ihs = 0; }
  else if (this.hasKept(p, "good_charity") && fee > 0) { note.push("charity pays the fee"); fee = 0; }
  let law = p.chatbot ? 0 : this.lawyerFee(p, "app");
  // A refugee's settlement application is free: being unable to pay a lawyer must not make their leave expire.
  if (s.free && s.settle && law > 0 && p.money < law) { note.push("an advice centre helps with the form for free"); law = 0; }
  const extra = (p.oldAddress ? 1 : 0) + (pri ? PRIORITY : 0);
  const ho = fee + ihs + extra;
  return { total: ho + law, ho, law, fee, ihs, extra, note: note.join(", ") };
};
G.finNeed = function (p) { const s = this.stageOf(p); return s.finreq && p.route.finreq ? this.finreq : 0; };

// Money: you cannot go below £0. Lose 1 Sanity for each £1,000 you cannot pay, at most 3 at a time.
G.pay = function (p, amt, why, kind) {
  if (amt <= 0 || p.out) return;
  const paid = Math.min(amt, p.money);
  p.stats.paid += paid; if (kind === "ho") p.stats.paidHO += paid; if (kind === "law") p.stats.paidLaw += paid; if (kind === "ihs") p.stats.paidIHS += paid;
  if (p.money >= amt - 1e-9) { p.money -= amt; this.log(p, `pays ${this.fmt(amt)}${why ? " (" + why + ")" : ""}.`); return; }
  const short = amt - p.money; p.money = 0;
  const s = Math.min(3, Math.ceil(short - 1e-9));
  p.lastShort = { amt: ((p.lastShort && p.lastShort.amt) || 0) + short, s: ((p.lastShort && p.lastShort.s) || 0) + s };
  this.log(p, `cannot pay ${this.fmt(amt)}${why ? " (" + why + ")" : ""}: pays what they have and loses ${s} Sanity.`, "bad");
  this.sanity(p, -s);
};
G.gain = function (p, amt, why) { p.money += amt; if (why) this.log(p, `receives ${this.fmt(amt)} (${why}).`); };
G.leaveUK = function (p, why, flag) {
  if (p.out || p.won) return;
  p.out = true; p.outRound = this.round; if (flag) p[flag] = true;
  this.log(p, why, "out");
  for (const c of p.kept) this.discard("life", c);
  p.kept = [];
};
G.remove = function (p, why) {
  if (p.out || p.won) return;
  p.out = true; p.removed = true; p.outRound = this.round;
  this.log(p, why, "out");
  for (const c of p.kept) this.discard("life", c);
  p.kept = [];
};
G.sanity = function (p, d) {
  if (p.out || p.won) return;
  p.sanity = Math.min(this.v.sanity, p.sanity + d);
  // Almost everyone granted protection keeps their leave (Migrant journey 2025: 99% of 2020 claimants granted leave still
  // held leave five years on). A recognised refugee at the end of their tether does not leave: there is nowhere to go.
  if (p.sanity <= 0 && p.routeKey === "asylum" && p.refugeeRound) { p.sanity = 1; this.log(p, "is at breaking point, but there is nowhere to go back to. Stays on 1 Sanity.", "bad"); return; }
  if (p.sanity <= 0) {
    p.sanity = 0; p.out = true; p.outRound = this.round;
    if (p.are) { p.absconded = true; this.log(p, "reaches 0 Sanity and stops reporting. The Home Office lists them as an absconder.", "out"); }
    else this.log(p, "reaches 0 Sanity, gives up and leaves the UK.", "out");
    for (const c of p.kept) this.discard("life", c);
    p.kept = [];
  }
};
G.working = function (p) { return !(p.route.legalAid && (p.stage === 0 || p.jobless)); };
G.permanent = function (p) { const s = this.stageOf(p); return !!(s && (s.settle || s.cit || s.asylum)); };
// What a card says for this player at this moment: some cards make no sense on some routes or stages.
G.variant = function (p, c) {
  if (c.id === "bad_col" && ((p.routeKey === "asylum" && p.stage === 0) || p.lapsed)) return Object.assign({}, c, { text: "Everything costs more. Lose £2,000.", line: "Everything costs more." });
  if (isBot(p) && c.kind === "Lawyer") {
    const t = { l_examined: "A caseworker reads the whole file the chatbot wrote. Nothing decided: draw again.", l_interview: "The chatbot cannot come with you. You answer the questions yourself. Draw again.", l_citations: "The chatbot cited a case that does not exist. Refused." }[c.id];
    if (t) return Object.assign({}, c, { text: t, line: undefined, eff: undefined });
  }
  const asylumNow = p.routeKey === "asylum" && !p.won && p.stage < p.route.stages.length - 1;
  const pending = p.pending || p.skip > 0;
  const claim = !!(p.route.legalAid && p.stage === 0), noJob = !claim && !this.working(p); // claim: still waiting on the asylum claim; noJob: a refugee who has not found work
  let alt = null;
  switch (c.id) {
    case "bad_closes": if (!p.route.legalAid) return Object.assign({}, c, { line: "The rent went up. The fees didn’t." }); break;
    case "rule_earned2": if (!(p.routeKey === "asylum" && p.irregular)) return Object.assign({}, c, { line: p.routeKey === "asylum" || p.overstayed ? "Twenty years. Really." : "Refugees now wait 20 or 30 years to settle." }); break;
    case "r_genuine": { const s = this.stageOf(p); alt = p.routeKey === "spouse" && s && !s.cit ? "Your relationship is “not genuine” because you met online." : "Your reasons are “not credible”. Nobody says which reasons."; break; }
    case "r_ai_summary": alt = p.routeKey === "asylum" ? "An AI summary of your interview gave the wrong country. Nobody read the transcript." : "An AI summary of your bank statements found money you do not have, and missed the money you do."; break;
    case "good_promotion": if (claim) alt = "A café offers you a job. An asylum seeker may only ask to work after a year, and then only in a degree-level job, so you say no. Nothing happens."; else if (noJob) alt = "You haven’t found a job yet, so there is nothing to be promoted in. Nothing happens."; break;
    case "good_employer": case "good_payrise": if (!this.working(p)) alt = "You don’t have an employer. Nothing happens."; break;
    case "ch_overtime": if (claim) alt = "Not for you: you cannot work while your asylum claim is pending. Nothing happens."; else if (noJob) alt = "Not for you: you haven’t found a job yet. Nothing happens."; break;
    case "bad_3c": if (!pending) alt = "You have no application pending, so your leave is not being extended by one. Nothing happens. This time."; break;
    case "bad_funeral": if (asylumNow) alt = "You fled that country. You cannot go back without losing your protection. Lose 3 Sanity."; break;
    case "bad_evisa": case "bad_evisa_photo": if (claim) alt = "You don’t have an eVisa yet. Nothing happens."; else if (noJob && c.id === "bad_evisa_photo") alt = "No employer is checking your eVisa yet, because you haven’t found a job. Nothing happens."; break;
    case "bad_dvla": if (claim) alt = "You don’t have a driving licence to revoke. Nothing happens."; break;
    case "bad_rent": if (claim) alt = "You live in Home Office accommodation, so there is no landlord to check you. There is mould. Lose 1 Sanity."; break;
    case "bad_portal": if (claim) alt = "An asylum claim is free, so there is nothing to pay. Nothing happens."; else if (noJob) alt = "You have nothing to pay the Home Office this year. Nothing happens."; break;
    case "g_nrpf": if (this.permanent(p)) alt = "The letter imposes a condition of no recourse to public funds. It doesn’t apply to you. Nobody at the council will believe this."; break;
    case "g_shorter": if (this.permanent(p) && !(this.stageOf(p) || {}).asylum) alt = "The letter says your status expires in five years. It doesn’t: it is permanent. Your employer would like to see it in writing."; break;
  }
  if (alt) {
    const sl = c.id === "r_genuine" ? (p.routeKey === "spouse" && alt.includes("met online") ? "You met online, so it is “not genuine”." : "Your reasons are “not credible”. Nobody says which.")
      : c.id === "r_ai_summary" ? (p.routeKey === "asylum" ? "An AI summary gave the wrong country. Nobody read the transcript." : "An AI summary misread your bank statements. Nobody read them.") : undefined;
    return Object.assign({}, c, { text: alt, alt: !["r_genuine", "r_ai_summary"].includes(c.id), line: sl, eff: sl ? c.eff : undefined });
  }
  if (c.id === "ch_ai_lawyer" && p.route.legalAid) return Object.assign({}, c, { kind: "Bad", title: "Your lawyer’s firm is short-staffed", text: "A trainee drafts your next grounds with a free chatbot, and nobody has time to check them. Nobody asks you. At your next review, appeal or judicial review, roll first.", line: "A free chatbot drafts your grounds. Nobody checks them.", eff: "Roll at your next challenge", options: undefined });
  if (c.id === "good_promotion" && !this.isSW(p)) return Object.assign({}, c, { line: "Well deserved. Your manager is delighted." }); // only a Skilled Worker has a sponsor
  if (c.id === "bad_nrpf") return Object.assign({}, c, { eff: "−£3,000 · −1 Sanity" });
  if (c.id === "bad_legalaid") return Object.assign({}, c, { eff: p.route.legalAid ? "New Cheap lawyer" : "Lawyer’s fees up, −£500" });
  if (c.id === "good_payrise" && !((this.isSW(p) && p.earnedAdd && p.stage <= this.settleIdx(p)) || (p.routeKey === "student" && p.studentEarned))) return Object.assign({}, c, { title: "A pay rise", text: "Gain £3,000.", line: undefined, eff: undefined });
  if (c.id === "good_employer") return this.isSW(p) || p.routeKey === "gt" ? Object.assign({}, c, { text: "Keep this card. Your next Home Office fee and health surcharge are paid for you.", eff: "Keep · next fee and surcharge paid" }) : Object.assign({}, c, { title: "A bonus at work", text: "Gain £1,000.", line: undefined, eff: undefined });
  if (c.id === "bad_sponsor" && !this.isSW(p)) return Object.assign({}, c, { title: "A friend’s employer loses its sponsor licence", text: "They have 60 days to find another sponsor or leave. Lose 1 Sanity.", line: undefined, eff: undefined });
  if (c.id === "bad_sponsor") return Object.assign({}, c, { text: "You have to find a new sponsor. Miss your next Income and pay £1,000, or your leave expires.", eff: "Miss next income and pay £1,000, or leave expires" });
  if (c.id === "bad_anygood" && p.route.legalAid) return Object.assign({}, c, { text: "Reveal your lawyer. Out of their depth or Overworked: lose 2 Sanity sorting out the mess. Excellent: you misread an email.", eff: "Reveal your lawyer · Out of their depth or Overworked: −2 Sanity · Excellent: you misread an email" });
  if (c.id === "rule_earned" && !this.isSW(p)) return Object.assign({}, c, { text: "Skilled Workers not yet settled now need ten years, not five, unless they earn at least £50,271. Not your route, this time. But if it takes ten years to settle, ten years is not long enough for anyone: the game is extended by five years." });
  if (c.id === "rule_sponsor" && !this.isSW(p)) return Object.assign({}, c, { text: c.text + " Not your route, this time." });
  if (c.id === "rule_finreq" && p.routeKey !== "spouse") return Object.assign({}, c, { text: c.text + " Not your route, this time." });
  if (c.id === "good_payrise") return Object.assign({}, c, p.routeKey === "student" && !p.switched
    ? { text: "You now earn enough to escape the ten-year route.", line: "You will earn over £50,271 when you switch, so the ten-year route no longer applies to you.", eff: "Off the ten-year route" }
    : { text: "You now earn over £50,271: the five years added by earned settlement are removed.", line: "You now earn over £50,271, so you are back on five years.", eff: "The 5 extra years before Settlement are removed" });
  return c;
};
// Cards that cannot happen at this stage are put back and another is drawn.
G.possible = function (p, c) {
  if (!this.working(p) && ["good_promotion", "good_employer", "good_payrise", "ch_overtime", "bad_evisa", "bad_evisa_photo", "bad_dvla", "bad_portal"].includes(c.id)) return false;
  if (c.id === "good_probono" && !["asylum", "private"].includes(p.routeKey)) return false; // barristers act for free in asylum and human rights cases, not for workers, students or partners with savings
  if (c.id === "bad_3c" && !(p.pending || p.skip > 0)) return false;
  if (c.id === "bad_nrpf" && (!this.working(p) || p.routeKey === "asylum" || this.permanent(p))) return false; // refugees and settled people can claim public funds
  if (c.id === "bad_oldaddress" && (this.round < 3 || (p.routeKey === "asylum" && p.stage === 0))) return false; // no old address yet; an asylum claim is free
  if (c.id === "ch_court") { const si = this.settleIdx(p); if (!(this.round > this.earnedRound && !p.won && !p.blocked && si >= 0 && p.stage <= si && !p.pending && !p.skip && !p.refused && !(p.routeKey === "asylum" && p.stage === 0))) return false;
    if (!(p.routeKey === "sw" || p.routeKey === "student" || (p.routeKey === "asylum" && this.earned2Done) || (p.routeKey === "private" && p.overstayed && this.earned2Done))) return false; }
  if (isBot(p) && ["good_guardian", "good_mail", "bad_anygood", "bad_closes", "bad_referred", "bad_legalaid", "ch_ai_lawyer", "ch_chatbot"].includes(c.id)) return false;
  if (c.id === "good_lifetest" && ((this.stageOf(p) || {}).asylum || p.won)) return false; // nobody sits it before their asylum claim is decided
  if (c.id === "bad_bank" && !(p.income > 0)) return false;
  if (c.id === "good_mp" && !p.pending) return false; // the MP chases an application, so there must be one
  if (c.id === "bad_portal" && !(p.stats.paidHO + p.stats.paidIHS > 0 && this.round + 2 <= this.v.years)) return false; // it took a payment twice: there must have been one, and the refund must come in the game
  if ((c.id === "bad_priority" || c.id === "good_mail") && this.round >= this.v.years) return false; // no next application in the last year
  if (c.id === "bad_priority" && p.routeKey === "asylum" && p.stage === 0) return false; // there is no Priority for an asylum claim
  if (c.id === "bad_ets" && (this.round < 3 || !(["sw", "student", "spouse", "private"].includes(p.routeKey) && p.stage <= this.settleIdx(p) && !p.pending && !p.skip && !p.refused))) return false;
  const s = this.stageOf(p);
  if (!s) return true;
  if (c.id === "r_stamp") return !!(p.route.finreq && s.finreq);
  if (c.id === "r_nhs" || c.id === "r_email") return !s.asylum; // r_email: never on the asylum claim itself, where it would cost the right of appeal
  if (c.id === "g_shorter") return !s.asylum && !s.review;
  return true;
};
G.hasKept = function (p, id) { return p.kept.some(c => c.id === id); };
G.useKept = function (p, id) { const k = p.kept.findIndex(c => c.id === id); if (k < 0) return false; this.discard("life", p.kept.splice(k, 1)[0]); return true; };
G.hireLawyer = function (p, pile) {
  if (p.lawyer && p.lawyer.pile !== "AI") this.discard(p.lawyer.pile === "Cheap" ? "cheap" : "expensive", p.lawyer);
  p.lawyer = this.draw(pile === "Cheap" ? "cheap" : "expensive");
  p.revealed = false; p.overworkedHit = false;
  p.stats.lawyerTypes.push(p.lawyer.pile + ":" + p.lawyer.type);
};
G.useChatbot = function* (p) {
  if (p.lawyer && p.lawyer.pile !== "AI") this.discard(p.lawyer.pile === "Cheap" ? "cheap" : "expensive", p.lawyer);
  p.lawyer = Object.assign({}, CHATBOT); p.revealed = true; p.overworkedHit = false;
  p.stats.lawyerTypes.push("AI:Chatbot");
  yield { type: "show", p, card: { kind: "LawyerAI", title: "A chatbot", text: CHATBOT.flavour, how: CHATBOT_HOW, sub: LAWYER_EFFECT.Chatbot } };
};
G.reveal = function* (p) {
  const l = p.lawyer;
  if (!p.revealed) {
    p.revealed = true; if (l.type !== "Excellent") p.askLawyer = true; // a disappointing lawyer: you may change at the start of next year
    this.log(p, `reveals their lawyer: ${l.type} (“${l.flavour}”).`, l.type === "Excellent" ? "good" : (l.type === "Out of their depth" ? "bad" : ""));
    const card = { kind: "Lawyer" + l.pile, title: l.type, text: l.flavour, sub: lawyerEffectText(l) };
    yield { type: "show", p, card };
    this.fxDone(); // what happens next belongs to the card that called the lawyer, not to the lawyer's card
  }
  return l.type;
};
// Kept for its callers: stops the step if the player has left the game.
G.crookStops = function* (p) { return !!p.out; };
G.ask = function* (p, key, prompt, options, info) {
  p.stats.asks = (p.stats.asks || 0) + 1;
  return yield { type: "ask", p, key, prompt, options, info };
};

// what a lawyer from this pile charges this player, for the choice of lawyer: an application (more for a family) and a challenge
G.lawyerQuote = function (p, k) {
  const f = LAWYER_FEES[k], rv = p.route.challenge === "review";
  return [["Application", this.fmt(f.app * (p.hh > 1 ? 1.5 : 1))], [rv ? "Review" : "Appeal", this.fmt(rv ? f.review : f.appeal)]];
};
// ------------------------------------------------------------------ main loop
G.main = function* () {
  this.log(null, `The game runs from ${this.year()} for ${this.v.years} years. ${this.players.length === 1 ? "One player." : this.players.length + " players."}`);
  for (const p of this.players) {
    if (p.routeKey === "asylum") { p.irregular = this.d6() >= 3; this.log(p, p.irregular ? "arrived irregularly, like most people who claim asylum." : "arrived on a visa and then claimed asylum."); }
    if (p.routeKey === "private") { p.overstayed = this.d6() >= 4; this.log(p, p.overstayed ? "overstayed a visa for a few months, years ago." : "has never overstayed."); }
    yield { type: "intro", p };
    if (p.route.legalAid) { this.hireLawyer(p, "Cheap"); p.stats.startPile = "Cheap"; this.log(p, "gets a legal aid lawyer (Cheap pile, no fees)."); continue; }
    const pile = k => { const f = LAWYER_FEES[k], o = this.lawyerQuote(p, k), n = k === "Cheap" ? "4 are Excellent, 3 Overworked and 1 Out of their depth" : "5 are Excellent, 2 Overworked and 1 Out of their depth";
      return { v: k, label: `${k} lawyer`, fees: o, detail: `${o.map(x => x[0] + " " + x[1]).join(", ")}, judicial review ${this.fmt(f.jr)}. Of the 8 in this pile, ${n}. You find out which when a card reveals them.`, short: k === "Cheap" ? "Usually good, often busy." : "More time for your case." }; };
    const ch = yield* this.ask(p, "lawyer0", `${p.ai || p.name === "You" ? "" : p.name + ": "}${p.route.name}${p.hh > 1 ? ", with " + p.famWho : ""}. You have ${this.fmt(p.money)}.`, [
      pile("Cheap"), pile("Expensive"),
      { v: "AI", label: "No lawyer: use a chatbot (free)", detail: CHATBOT_HOW, short: "Instant answers, day or night." },
    ]);
    p.stats.startPile = ch;
    if (ch === "AI") { yield* this.useChatbot(p); this.log(p, `starts on ${p.route.name} with a chatbot instead of a lawyer.`); continue; }
    this.hireLawyer(p, ch);
    this.log(p, `starts on ${p.route.name} with ${ch === "Expensive" ? "an" : "a"} ${ch} lawyer.`);
  }
  while (!this.over) {
    if (this.round > 1) {
      this.feeIdx *= 1 + ANNUAL_RISE;
      this.deletedRoute = null;
      this.log(null, `April ${this.year()}: Home Office fees rise by ${Math.round(ANNUAL_RISE * 1000) / 10}%.`, "fee");
      const rc = this.round === 2 && this.englishCard ? this.englishCard : this.round === this.earnedRound ? this.earnedCard : this.round === this.earned2Round ? this.earned2Card : this.draw("rules");
      this.log(null, `Statement of Changes: ${rc.title}.`, "rule");
      const h = this.inPlay().find(q => !q.ai);
      this.phase = "rule";
      if (h) yield { type: "show", p: h, card: this.variant(h, rc), deck: "Rule", shared: true };
      yield* this.rule(rc);
      if (rc.id !== "rule_earned" && rc.id !== "rule_earned2" && rc.id !== "rule_english") this.discard("rules", rc);
      for (const q of this.players) if (!q.ai && q.out && q.outRound === this.round && !q.seenOut) { q.seenOut = true; yield { type: "turnEnd", p: q }; }
    }
    for (const p of this.players) {
      if (this.over) break;
      if (p.out || p.won) continue;
      yield* this.turn(p);
    }
    for (const q of this.players) q.hist.push({ year: this.year(), money: q.money, ho: q.stats.paidHO, ihs: q.stats.paidIHS, law: q.stats.paidLaw, sanity: q.sanity, stage: q.stage, won: q.won, out: q.out });
    if (!this.inPlay().length) {
      this.over = true;
      this.endReason = this.players.some(q => q.won) ? "allDone" : "everyone";
      this.log(null, this.endReason === "allDone" ? "Nobody is left waiting. The game ends." : this.players.length === 1 ? "The game ends." : "Nobody is left in the game.", this.endReason === "allDone" ? "win" : "out");
      break;
    }
    if (this.round >= this.v.years) {
      this.over = true; this.endReason = "time";
      this.log(null, `${this.v.years} years have passed. Anyone not yet a citizen is still waiting. The Home Office thanks you for your contribution.`, "out");
      break;
    }
    this.round++;
  }
  return { winner: this.winner };
};

// Recognised as a refugee: asylum support ends, and with it the Home Office accommodation
G.moveOut = function* (p) {
  if (!p.moveOn || p.out) return;
  p.moveOn = false;
  yield { type: "show", p, card: { kind: "Support", id: "move_on", title: "42 days to move out", text: "You have 42 days to leave your Home Office accommodation. Lose 2 Sanity.", line: "You have 42 days to leave your Home Office accommodation.", eff: "−2 Sanity" } };
  this.sanity(p, -2); this.log(p, "has 42 days to leave Home Office accommodation: loses 2 Sanity.", "bad"); // after the card, so its effect shows on it
};
G.turn = function* (p) {
  this.fxDone();
  yield* this.moveOut(p);
  let it, last = null;
  if (p.cont) { // a case is in the courts: the year still happens, and the hearing comes when its year arrives
    const hearing = p.skip <= 1; p.skip = Math.max(0, p.skip - 1);
    yield* this.courtYear(p, hearing);
    if (p.out || p.won || this.over) { p.cont = null; if (p.out || p.won) yield { type: "turnEnd", p }; return; }
    if (!hearing) { yield { type: "turnEnd", p }; return; }
    it = p.cont; p.cont = null;
  } else it = this.turnBody(p);
  let r = it.next();
  while (!r.done) {
    if (r.value && r.value.type === "suspend") { p.cont = it; this.trackIdle(p, false); yield { type: "turnEnd", p }; return; }
    last = r.value; const a = yield r.value; r = it.next(a);
  }
  if ((p.out || p.won) && !(last && last.type === "turnEnd" && last.p === p)) yield { type: "turnEnd", p };
};
// A year while your case waits in the courts: wages, a choice and a Life card as usual, but nothing to apply for.
// In the hearing year the turn stops before the choice, and the hearing follows the Life card.
G.courtYear = function* (p, hearing) {
  this.phase = "court";
  yield { type: "turnStart", p };
  this.fxDone();
  yield* this.payday(p);
  this.fxDone();
  if (!hearing) { yield* this.quietYear(p); this.fxDone(); if (p.out || this.over || p.auto && p.won) return; }
  this.phase = "life";
  yield* this.lifeStep(p);
  if (p.out || this.over) return;
  const c = p.court || {}, limbo = p.routeKey === "asylum" && p.stage === 0 && !p.won;
  const title = c.kind === "won" ? "The Home Office finds out it lost" : hearing ? (c.kind === "review" ? "Your review is decided" : "Your hearing") : (c.kind === "review" ? "Waiting for the review" : "Waiting for your hearing");
  const text = c.kind === "won" ? "Your lawyer asked where your visa is. Somebody checked." : hearing ? (c.kind === "review" ? "A caseworker has finally opened your file." : "Your case is called on.") : `${c.kind === "review" ? "Decision" : "Hearing"} expected in ${this.year() + p.skip}.${limbo ? " You still cannot work." : ""}`;
  yield { type: "show", p, card: { kind: "Court", id: hearing ? "court_due" : "court_wait", title, text, line: text, eff: limbo && !hearing ? "−1 Sanity" : hearing ? "" : "Nothing you can do to hurry it" } };
  if (limbo && !hearing) { this.sanity(p, -1); this.log(p, "waits in limbo for the hearing, with no right to work: −1 Sanity.", "bad"); }
  else this.log(p, c.kind === "won" ? "hears from the Home Office at last." : hearing ? "has the hearing this year." : `waits for the ${c.label || "hearing"} (expected ${this.year() + p.skip}).`);
};
// Two or three times in a long game, somewhere else makes you an offer. Returns true if the player goes.
G.leaveOffer = function* (p) {
  if (p.won || p.out || p.auto || p.pending || LEAVE_RATE[p.routeKey] == null || (p.routeKey === "student" && !p.switched)) return false;
  if (p.stage > this.settleIdx(p) || this.round < 2 || this.round - (p.lastOffer || -9) < LEAVE_GAP) return false;
  if (this.rand() >= LEAVE_OFFER_CHANCE) return false;
  const seen = p.offersSeen || (p.offersSeen = []);
  const pool = LEAVE_OFFERS.filter(c => !seen.includes(c.id) && (!c.family || p.hh > 1) && (!c.spouse || p.routeKey === "spouse"));
  if (!pool.length) return false;
  const c = Object.assign({}, pool[Math.floor(this.rand() * pool.length)]);
  seen.push(c.id); p.lastOffer = this.round;
  this.log(p, `is tempted to leave: ${c.title}.`);
  yield { type: "show", p, card: c, deck: "Life" };
  const ch = yield* this.ask(p, "life:leave", c.title, [
    { v: "stay", label: "Stay in the UK", detail: c.stay ? `Lose ${-c.stay} Sanity.` : "Nothing changes. You have a form to fill in." },
    { v: "go", label: "Go", detail: c.goDetail }]);
  if (ch === "go") { this.leaveUK(p, "chooses to leave the UK.", "choseLeave"); return true; }
  if (c.stay) this.sanity(p, c.stay);
  this.log(p, "decides to stay.");
  return p.out;
};
G.lifeStep = function* (p) {
  let lc = this.draw("life");
  // The English test scandal was real, but one card in the pack accused one player in five. It now comes up a quarter as often.
  if (lc.id === "bad_ets" && this.rand() < 0.75) { this.discard("life", lc); lc = this.draw("life"); }
  for (let k = 0; k < 20 && !this.possible(p, lc); k++) { this.discard("life", lc); lc = this.draw("life"); }
  const lv = Object.assign({}, this.variant(p, lc));
  this.log(p, `draws Life: ${lv.title}${/[.?!”]$/.test(lv.title) ? "" : "."}`, lc.kind === "Good" ? "good" : (lc.kind === "Bad" ? "bad" : ""));
  yield { type: "show", p, card: lv, deck: "Life" };
  yield* this.life(p, lc, lv.alt, lv);
  this.fxDone();
};
// How long each kind of case waits before it is heard, in years. Tribunal appeals: the average asylum appeal decided in
// July to September 2026 had taken 71 weeks, and appeals lodged in 2026 face about three years (Free Movement,
// 11 June and 10 December 2026). The Upper Tribunal and Court of Appeal lengths are estimates: no published figures found.
const COURT_WAIT = { review: 1, appeal: 2, jr: 1, coa: 2 };
G.payday = function* (p) {
  if (p.noIncome > 0) { p.noIncome--; this.log(p, "has no savings this year."); yield { type: "show", p, card: { kind: "Pay", title: "No wages this year", text: (p.noIncomeWhy || "Your wages stopped.") + " Rent did not.", amt: 0 } }; p.noIncomeWhy = ""; }
  else if (p.routeKey === "asylum" && p.stage > 0 && p.jobless && !p.won) { yield { type: "show", p, card: { kind: "Pay", cap: "Benefits", title: "Universal Credit", text: "It covers rent and food, just. Nothing left to save.", amt: 0 } }; this.log(p, "claims Universal Credit: nothing left to save."); }
  else if (p.income > 0) { yield { type: "show", p, card: { kind: "Pay", title: "Payday", text: "", amt: p.income } }; this.gain(p, p.income); p.stats.wages += p.income; this.log(p, `saves ${this.fmt(p.income)} from wages this year.`, "good"); }
};
G.turnBody = function* (p) {
  this.curr = p;
  this.phase = p.skip > 0 ? "court" : "move"; // where in the year the game is: read by the page's step strip only
  if (p.skip > 0) { // a year in the courts: you still get your turn, and your wages if you can work
    p.skip--;
    yield { type: "turnStart", p };
    this.fxDone();
    yield* this.payday(p);
    this.fxDone();
    yield { type: "show", p, card: { kind: "Court", id: "court_wait", title: "A year in the courts", text: p.skip > 0 ? "Your case is still in the courts. There is nothing to do but wait." : "The courts are done with you. Next year you find out what the Home Office does about it.", eff: "Nothing to do this year" } };
    this.log(p, "spends the year in the courts and waiting for the Home Office to act on the result.");
    this.trackIdle(p, true); yield { type: "turnEnd", p }; return;
  }
  const asks0 = p.stats.asks || 0;
  yield { type: "turnStart", p };
  if (p.revealed && !p.route.legalAid && this.round > 1 && p.askLawyer) { // only after something has gone wrong with your lawyer
    p.askLawyer = false;
    const bot = isBot(p);
    const ch = yield* this.ask(p, "changeLawyer", bot ? "Start of your year: keep the chatbot or hire a lawyer?" : "Start of your year: keep your lawyer or change?", [
      { v: "keep", label: bot ? "Keep the chatbot" : "Keep your lawyer", detail: bot ? "Free. Instant answers, day or night." : `Your lawyer is ${p.lawyer.type} (${p.lawyer.pile}).` },
      { v: "Cheap", label: "Cheap lawyer", fees: this.lawyerQuote(p, "Cheap"), detail: "Usually good, often busy." },
      { v: "Expensive", label: "Expensive lawyer", fees: this.lawyerQuote(p, "Expensive"), detail: "More time for your case." },
    ].concat(bot ? [] : [{ v: "AI", label: "Use a chatbot instead (free)", detail: CHATBOT_HOW, short: "Instant answers, day or night." }]));
    if (ch === "AI") { yield* this.useChatbot(p); this.log(p, "sacks their lawyer and uses a chatbot instead."); }
    else if (ch !== "keep") { this.hireLawyer(p, ch); this.log(p, bot ? `hires a ${ch} lawyer.` : `changes to a new ${ch} lawyer.`); }
  }
  p.refunds = p.refunds.filter(r => { if (r.round <= this.round) { this.gain(p, r.amt); this.log(p, `gets ${this.fmt(r.amt)} back from the payment portal.`, "good"); return false; } return true; });
  this.fxDone();
  yield* this.payday(p);
  this.fxDone();
  if (!p.won) { yield* this.quietYear(p); this.fxDone(); if (p.out || this.over) return; if (p.won) { this.trackIdle(p, false); yield { type: "turnEnd", p }; return; } }
  const asks1 = p.stats.asks || 0;
  this.phase = "life";
  if (yield* this.leaveOffer(p)) return;
  this.fxDone();
  yield* this.lifeStep(p);
  if (p.out || this.over) return;
  this.phase = "ho";
  yield* this.applyStep(p);
  yield* this.moveOut(p);
  if (p.sponsorDue != null && (p.won || p.stage > this.settleIdx(p))) p.sponsorDue = null;
  if (p.sponsorDue != null && !p.out && p.sponsorDue <= this.round) {
    if (p.money >= 1) { this.pay(p, 1, "finding a new sponsor"); p.noIncome += 1; p.noIncomeWhy = "Between sponsors, your wages stopped."; this.log(p, "finds a new sponsor."); }
    else { this.log(p, "cannot find a new sponsor in time: leave expires.", "bad"); yield* this.expire(p, "You could not afford to find a new sponsor in time."); }
    p.sponsorDue = null;
  }
  const idle = (p.stats.asks || 0) === asks1;
  if (!p.out && !p.won && p.routeKey === "asylum" && this.earned2Done && p.stage > 0 && p.stage <= this.settleIdx(p) && !p.pwsAsked && !p.jobless && this.round > (p.refugeeRound || this.round)) {
    p.pwsAsked = true;
    const now = this.yearsToSettle(p, true);
    if (now > 10) {
      const ch = yield* this.ask(p, "pws", `You have found work since you were recognised as a refugee. Switch to Protection Work and Study?`, [
        { v: "switch", label: "Switch", detail: `Settlement ten years from now, in about ${this.year() + 10}. Your years as a refugee so far do not count.` },
        { v: "stay", label: "Stay on Core Protection", detail: `Settlement in about ${this.year() + now}.` }]);
      if (ch === "switch") { p.addWait[this.settleIdx(p)] = Math.max(0, p.addWait[this.settleIdx(p)] - (now - 10)); p.coreAdd = Math.max(0, (p.coreAdd || 0) - (now - 10)); p.pws = true; this.log(p, `switches to Protection Work and Study: Settlement in ${this.year() + 10}.`, "good"); }
    }
  }
  this.trackIdle(p, idle);
  if (!p.out || p.outRound === this.round) yield { type: "turnEnd", p };
};
// The earliest year this player could become British if everything from now on succeeds first time.
G.citizenshipYear = function (p) {
  const si = this.settleIdx(p), st = p.route.stages, ci = st.findIndex(s => s.cit);
  if (si < 0 || ci < 0) return 9999;
  let y = this.year() + this.yearsToSettle(p, true);
  if (p.stage <= ci) y += (p.stage === ci ? 0 : 1 + st[ci].wait + p.addWait[ci]);
  return y;
};
// How far short of the next fee this player will be when it falls due, on wages alone (0 if they will have enough).
G.feeShort = function (p) {
  const s = this.stageOf(p); if (!s || s.free || p.won || p.pending || p.cont) return 0;
  const yrs = Math.max(0, this.waitNeeded(p) - p.waited - 1), need = this.appCost(p, false).total + this.finNeed(p);
  return Math.max(0, Math.round((need - p.money - (p.income || 0) * yrs) * 1000) / 1000);
};
// Every year, before the Life card: the player chooses how to spend it.
G.quietYear = function* (p) {
  const work = this.working(p), la = p.route.legalAid;
  const prepCost = la ? 0 : Math.round(LAWYER_FEES[p.lawyer.pile || "Cheap"].app * 0.4 * 10) / 10, bot = isBot(p);
  const shifts = Math.round(2 * (p.hh > 1 ? 1.4 : 1) * 10) / 10;
  const short = work ? this.feeShort(p) : 0;
  const shiftOpt = { v: "shifts", label: `Work extra shifts (+${this.fmt(shifts)})`, detail: short > 0 ? `On your wages alone you will be about ${this.fmt(short)} short of your next fee. Lose 1 Sanity.` : "You are on course to afford your next fee without them. Lose 1 Sanity." };
  const opts = [
    work ? shiftOpt
         : p.jobless ? { v: "job", label: "Look for work", detail: `Roll 5 or 6 to find a job${p.sanity <= 5 ? " (with your Sanity at 5 or less, you need a 6)" : "; with Sanity 5 or less you need a 6"}. Many refugees struggle: interrupted education, English still improving, trauma, and employers wary of 30-month permission. Roll a 1 and you lose 1 Sanity.`, short: `Employers are wary of 30-month permission. Roll 5 or 6 for a job${p.sanity <= 5 ? " (6, with your Sanity this low)" : ""}. Roll 1: −1 Sanity.` }
         : { v: "volunteer", label: "Volunteer at a food bank", detail: "You cannot work. +1 Sanity, and the food bank writes you a letter: keep it for +1 to one review, appeal or judicial review roll.", short: "+1 Sanity, and a letter of support: +1 on one appeal or review roll." },
    { v: "rest", label: "Rest", detail: p.sanity >= this.v.sanity ? "Your Sanity is full: you are as well as you are going to get." : "Roll 4 or more: you actually switch off. +1 Sanity.", disabled: p.sanity >= this.v.sanity },
    { v: "help", label: "Ask for help (free)", detail: "A charity, a community group, a friend of a friend. Roll 5 or 6: draw a good Life card.", short: "A friend of a friend. Roll 5 or 6: a good Life card." },
  ];
  if (work && !short) opts.push(opts.shift()); // extra shifts come first only when the money is needed
  const palCost = la ? 0 : LAWYER_FEES[p.lawyer.pile || "Cheap"].review;
  const firstClaim = p.routeKey === "asylum" && !!(this.stageOf(p) || {}).asylum && !p.refused && !p.freshClaim && !p.won;
  if (p.pending) {
    opts.push({ v: "mp", label: "Ask your MP to chase the Home Office", detail: "Free." });
    if (!p.pending.pal) opts.push({ v: "pal", label: la || bot ? "Pre-action letter about the delay" + (bot ? " (free)" : "") : `Pre-action letter about the delay (${this.fmt(palCost)})`, detail: (bot ? "The chatbot drafts it and threatens judicial review." : "Your lawyer threatens judicial review.") + " Roll 5 or 6 and the Home Office decides your application this year.", short: "Threaten judicial review. Roll 5 or 6: decided this year.", disabled: !la && p.money < palCost });
  }
  else if (!p.prepared && this.stageOf(p) && !p.cont) opts.push(firstClaim ? { v: "prep", label: "Send more evidence for your claim", detail: (la ? "Your legal aid lawyer squeezes you in. Lose 1 Sanity chasing them. " : bot ? "The chatbot drafts a statement. It looks perfect. " : "Your lawyer prepares a perfect bundle. ") + "If your claim is refused, roll: 4 or more and the caseworker actually reads it, so draw again.", short: (la ? "−1 Sanity chasing your lawyer. " : "") + "If refused, roll 4+: the caseworker reads it. Draw again.", disabled: !la && p.money < prepCost } : { v: "prep", label: la || bot ? "Get ready early" + (bot ? " (free)" : "") : `Get ready early (${this.fmt(prepCost)})`, detail: (la ? "Your legal aid lawyer squeezes you in. Lose 1 Sanity chasing them. " : bot ? "The chatbot prepares a bundle. It looks perfect. " : "Your lawyer prepares a perfect bundle. ") + "If your next application is refused, roll: 4 or more and the caseworker actually reads it, so draw again.", short: (la ? "−1 Sanity chasing your lawyer. " : bot ? "A chatbot bundle. " : "A perfect bundle. ") + "If refused, roll 4+: the caseworker reads it. Draw again.", disabled: !la && p.money < prepCost });
  const citYear = this.citizenshipYear(p), lastYear = this.v.firstYear + this.v.years - 1;
  if (this.round > this.earnedRound && (p.blocked || citYear > lastYear)) opts[this.earned2Done && p.stage <= this.settleIdx(p) || p.blocked ? "unshift" : "push"]({ v: "ff", label: "Skip to the end", detail: p.blocked ? "You can never become British on this route. The game plays out the remaining years for you: wages, fees and events still happen." : `At this rate you cannot become British before the game ends. The game plays out the remaining years for you: wages, fees and events still happen.` , short: p.blocked ? "You can never become British on this route. The game plays out the rest." : "You cannot become British in time. The game plays out the rest." });
  const waitHead = p.cont && p.court && p.court.kind === "won" ? "you won, but the Home Office has not noticed. How do you spend the year?" : p.cont ? `your ${p.court && p.court.kind === "review" ? "review" : "case"} is waiting in the queue. How do you spend the year?` : firstClaim ? "your asylum claim is with the Home Office. How do you spend the year while you wait?" : p.pending ? "your application is with the Home Office. How do you spend the year while you wait?" : "how do you spend this year?";
  const ch = yield* this.ask(p, "quiet", `${this.year()}: ${waitHead}`, opts);
  if (ch === "ff") { p.auto = true; this.log(p, "skips to the end of the game."); return; }
  if (ch === "shifts") { this.gain(p, shifts); p.stats.wages += shifts; this.sanity(p, -1); this.log(p, `works extra shifts: +${this.fmt(shifts)}, loses 1 Sanity.`); }
  else if (ch === "volunteer") { this.sanity(p, 1); p.kept.push({ id: "good_neighbours", kind: "Good", temp: 1, title: "A letter from the food bank", text: "+1 to one review, appeal or judicial review roll." }); this.log(p, "volunteers at a food bank: +1 Sanity and a letter of support.", "good"); }
  else if (ch === "rest" && p.sanity >= this.v.sanity) this.log(p, "rests.");
  else if (ch === "rest") {
    const r = this.d6();
    yield { type: "show", p, card: D(r, "Trying to rest", r >= 4 ? "4 or more: you actually switch off. +1 Sanity." : "You lie awake thinking about the Home Office.", r >= 4, "You need 4 or more.") };
    if (r >= 4) this.sanity(p, 1);
    this.log(p, `tries to rest (rolled ${r})${r >= 4 ? ": +1 Sanity." : ": no rest."}`);
  }
  else if (ch === "help") {
    const r = this.d6();
    yield { type: "show", p, card: D(r, "Asking for help", r >= 5 ? "5 or 6: someone helps." : "Everyone is kind. Nobody can help.", r >= 5, "You need 5 or 6.") };
    if (r < 5) { this.log(p, `asks for help (rolled ${r}): nobody can help.`); }
    else {
      let gc = this.draw("life");
      for (let k = 0; k < 40 && !(gc.kind === "Good" && this.possible(p, gc)); k++) { this.discard("life", gc); gc = this.draw("life"); }
      if (gc.kind !== "Good") { this.discard("life", gc); this.sanity(p, 1); this.log(p, `asks for help (rolled ${r}): +1 Sanity.`, "good"); }
      else {
        const gv = Object.assign({}, this.variant(p, gc));
        this.log(p, `asks for help (rolled ${r}): ${gv.title}.`, "good");
        yield { type: "show", p, card: gv, deck: "Life" };
        yield* this.life(p, gc, gv.alt, gv);
      }
    }
  }
  else if (ch === "job") {
    const need = p.sanity <= 5 ? 6 : 5, r = this.d6();
    yield { type: "show", p, card: D(r, "Looking for work", r >= need ? `${need === 6 ? "6" : "5 or 6"}: you find a job.` : r === 1 ? "1: another rejection, and this one hurts. Lose 1 Sanity." : "Nothing yet.", r >= need, `You need ${need === 6 ? "a 6, because your Sanity is 5 or less" : "5 or 6"}.`) };
    if (r >= need) { p.jobless = false; p.income = 1.5 * (p.hh > 1 ? FAMILY_SAVE : 1); this.log(p, `rolls ${r}: finds a job (saves ${this.fmt(p.income)} a year).`, "good"); }
    else if (r === 1) { this.sanity(p, -1); this.log(p, `rolls ${r}: no job, and loses 1 Sanity.`, "bad"); }
    else this.log(p, `rolls ${r}: no job yet.`);
  }
  else if (ch === "mp") {
    yield { type: "show", p, card: { kind: "Bad", title: "Your MP’s reply", text: "Three months later: “The application is being considered in line with published service standards.” Nothing happens." } };
    this.log(p, "asks their MP to chase. The Home Office replies that the application is being considered.");
  }
  else if (ch === "pal") {
    if (!la) this.pay(p, palCost, "pre-action letter", "law");
    p.pending.pal = true;
    const r = this.d6();
    yield { type: "show", p, card: D(r, "Your pre-action letter", r >= 5 ? "5 or 6: the Home Office decides your application now." : "A holding reply. Nothing happens.", r >= 5) };
    if (r >= 5) { this.log(p, `sends a pre-action letter and rolls ${r}: the Home Office decides.`, "good"); p.pending = null; yield* this.decide(p, "decided"); }
    else this.log(p, `sends a pre-action letter and rolls ${r}: a holding reply.`);
  }
  else if (ch === "prep") { if (la) this.sanity(p, -1); else this.pay(p, prepCost, "early preparation", "law"); p.prepared = true; p.prepYear = this.year(); p.prepEvidence = firstClaim; this.log(p, firstClaim ? "sends more evidence for the asylum claim." : "gets the next application ready early."); }
};
G.trackIdle = function (p, idle) {
  if (idle) { p.stats.turnsIdle++; p.stats.idleRun++; p.stats.maxIdleRun = Math.max(p.stats.maxIdleRun, p.stats.idleRun); } else p.stats.idleRun = 0;
};

G.applyStep = function* (p) {
  if (p.pending) {
    if (p.pending.turns > 1) { p.pending.turns--; this.log(p, "is still waiting for a decision."); return; }
    p.pending = null;
    if (p.deception) { p.deception = false; this.log(p, "the pending application is refused for deception (the consultant’s fake document). No review or appeal.", "bad"); yield* this.refused(p, { title: "Refused: deception", text: "The consultant’s fake document.", noChallenge: true }); return; }
    this.log(p, "draws again for their pending application.");
    yield* this.decide(p, false); return;
  }
  const s = this.stageOf(p);
  if (p.earnedDeferred && (p.stage !== this.settleIdx(p) || p.earnedAdd)) p.earnedDeferred = false;
  if (p.earnedDeferred) {
    p.earnedDeferred = false; const r = this.d6();
    if (!p.ai) yield { type: "show", p, card: D(r, "Do you earn £50,271?", (r >= 5 ? "5 or 6: yes. Five years still, but one chance to apply." : "No. Five more years before Settlement.") + " Your last application was refused, so the next one is under earned settlement.", r >= 5) };
    if (r >= 5) { p.oneBite = true; this.log(p, `rolls ${r}: earns over £50,271. Five years still, but one chance only.`); }
    else { p.addWait[this.settleIdx(p)] += 5; p.earnedAdd = 5; this.log(p, `rolls ${r}: ten-year route. Five more years before Settlement.`, "bad"); this.addEarnedExt(p); return; }
  }
  if (s.sponsor && !p.sponsorFound && !p.refused) {
    p.sponsorTries = (p.sponsorTries || 0) + 1;
    const last = p.sponsorTries >= 2, r = this.d6();
    yield { type: "show", p, card: Object.assign(D(r, "Will anyone sponsor you?", r >= 4 ? "4 or more: an employer offers you a sponsored job." : last ? "No sponsor, and your Graduate visa is running out." : "Not yet. Lots of interviews. Keep looking.", r >= 4, last ? "You need 4 or more. This is your last chance before your Graduate visa ends." : "You need 4 or more."), {}) };
    if (r >= 4) { p.sponsorFound = true; p.waited = this.waitNeeded(p); p.mustApply = true; this.log(p, `rolls ${r}: finds an employer who will sponsor them.`, "good"); }
    else if (last) { this.leaveUK(p, `rolls ${r}: no sponsor before the Graduate visa runs out. Leaves the UK.`, "gradExpired"); return; }
    else { p.waited++; this.log(p, `rolls ${r}: no sponsor yet; keeps looking on the Graduate visa.`); return; }
  }
  const eligible = p.refused || p.freeReapply || p.waited >= this.waitNeeded(p);
  if (!eligible) { p.waited++; this.log(p, this.waitNeeded(p) > 1 ? `waits a year towards ${s.name} (${p.waited} of ${this.waitNeeded(p)}).` : `waits a year towards ${s.name}.`); return; }
  if (this.deletedRoute === p.routeKey && !s.cit) { this.log(p, "cannot apply: the route has been accidentally deleted. It will be back next year.", "bad"); return; }
  if (s.asylum) {
    p.stats.applications++;
    if (p.refused) {
      if (p.are) { yield* this.areYear(p); if (p.out) return; }
      if (!p.freshReady) {
        const r = this.d6(), hurt = r <= 2 && !p.are;
        yield { type: "show", p, card: Object.assign(D(r, "New evidence?", r === 6 ? "6: something new. Roll again to see whether it is evidence the Home Office will treat as new." : hurt ? "Nothing new. Refused, no support, no right to work. Lose 1 Sanity." : "Nothing new this year.", r === 6, "You need a 6 to find something new for a fresh claim."), {}) };
        if (r === 6) {
          const r2 = this.d6();
          yield { type: "show", p, card: Object.assign(D(r2, "Is it really new?", r2 === 6 ? "6: genuinely new and credible. You lodge further submissions in person. A decision will take at least a year." : "The Home Office has seen it before, or will say it adds nothing. Nothing happens.", r2 === 6, "You need a 6."), {}) };
          if (r2 === 6) { p.freshReady = true; this.log(p, `rolls ${r} then ${r2}: finds new evidence and lodges further submissions.`, "good"); }
          else this.log(p, `rolls ${r} then ${r2}: the evidence is not new enough.`);
        }
        else { this.log(p, `rolls ${r}: no new evidence; still refused.`, hurt ? "bad" : ""); if (hurt) this.sanity(p, -1); }
        return;
      }
      p.freshReady = false; p.refused = false; p.freshClaim = true;
      this.log(p, "the Home Office decides the further submissions.");
      yield* this.decide(p, false); return;
    }
    const r = this.d6();
    yield { type: "show", p, card: D(r, "Will they decide your claim?", r >= 4 ? "4 or more: your claim is decided this year." : r === 1 ? "1: still waiting, with no end in sight. Lose 1 Sanity." : "Still waiting. You needed 4 or more.", r >= 4) };
    if (r >= 4) { this.log(p, `rolls ${r}: the claim is decided.`); yield* this.decide(p, "decided"); }
    else if (r === 1) { this.log(p, `rolls ${r}: still waiting for an asylum decision, with no end in sight. Loses 1 Sanity.`, "bad"); this.sanity(p, -1); }
    else this.log(p, `rolls ${r}: still waiting for an asylum decision.`);
    if (r < 4 && !p.out) {
      p.asylumWaits = (p.asylumWaits || 0) + 1;
      if (p.asylumWaits >= 2) {
        const ch = yield* this.ask(p, "delay", `You have been waiting ${p.asylumWaits} years for a decision. Challenge the delay?`, [
          { v: "letter", label: "Pre-action letter about the delay", detail: "Your legal aid lawyer threatens judicial review. Roll 5 or 6 and the Home Office agrees to decide your claim now. Otherwise nothing happens, except that you lose 1 Sanity waiting for a reply." },
          { v: "wait", label: "Keep waiting", detail: "Nothing happens." }]);
        if (ch === "letter") {
          const r2 = this.d6();
          yield { type: "show", p, card: D(r2, "Your delay letter", r2 >= 5 ? "5 or 6: the Home Office agrees to decide your claim now." : "No reply. Lose 1 Sanity.", r2 >= 5) };
          if (r2 >= 5) { this.log(p, `sends a pre-action letter about the delay and rolls ${r2}: the Home Office agrees to decide.`, "good"); yield* this.decide(p, "decided"); }
          else { this.log(p, `sends a pre-action letter about the delay and rolls ${r2}: no reply.`, "bad"); this.sanity(p, -1); }
        }
      }
    }
    return;
  }
  if (s.review) {
    p.stats.applications++;
    if (this.v.oldRules) { this.grant(p, null); return; } // refugees used to get five years, with no safe return review
    const r = this.d6();
    this.log(p, `has a safe return review and rolls ${r}.`);
    yield { type: "show", p, card: D(r, "Safe return review", r === 1 ? "1: the Home Office says your country is now safe." : "2 or more: you can stay.", r > 1) };
    if (r === 1) { this.log(p, "the Home Office says the country is now safe. Refused.", "bad"); yield* this.refused(p, { title: "Refused: your country is now safe", text: "According to a country policy note written by someone who has never been there." }); }
    else this.grant(p, null);
    return;
  }
  if (s.cit && p.noCitizenship) {
    this.log(p, "applies for citizenship and is refused on good character: they entered the UK irregularly.", "bad");
    p.stats.applications++;
    const c = this.appCost(p, false); this.pay(p, c.ho, "naturalisation fee", "ho"); this.pay(p, c.law, "lawyer", "law");
    yield* this.refused(p, { title: "Refused: good character", text: "You entered the UK illegally. You were fleeing persecution. The guidance does not mind.", noChallenge: true, permanent: true });
    return;
  }
  if (s.graduate && !p.freeReapply) { const r = yield* this.studyEnd(p); if (r !== "grad") return; p.forceApply = true; }
  const c = this.appCost(p, false), cp = this.appCost(p, true), fin = this.finNeed(p);
  const can = p.money >= c.total + fin - 1e-9, canPri = p.money >= cp.total + fin - 1e-9 && !p.noPriority;
  const breakdown = `Home Office fee ${this.fmt(c.fee || 0)}${c.ihs ? ", health surcharge " + this.fmt(c.ihs) : ""}${c.extra ? ", extra " + this.fmt(c.extra) : ""}, lawyer ${this.fmt(c.law)}${c.note ? " (" + c.note + ")" : ""}${p.hh > 1 ? (p.payers === 3 ? ". For you and your two children." : ". For four people.") : "."}`;
  const reap = p.refused && !p.freeReapply ? " Reapplying after a refusal also costs 1 Sanity." : "";
  const strict = p.oneBite && s.settle;
  const deadline = s.cit ? "You are settled: there is no deadline for citizenship." : strict ? "One chance: if you do not apply now, you wait five more years." : (p.idle >= 1 ? "Last chance: if you do not apply this year, your leave expires (lose 3 Sanity, go back a stage)." : "You may wait one year, but no longer.");
  const forced = p.forceApply; p.forceApply = false;
  const must = p.mustApply && !s.cit;
  const ch = forced ? "apply" : yield* this.ask(p, "apply", `You can apply for ${applyName(s.name)}.`, [
    { v: "apply", label: `${/^Switch/.test(s.name) ? s.name : "Apply for " + s.name} (${this.fmt(c.total)})`, detail: breakdown + (fin ? ` You must also hold ${this.fmt(fin)} (financial requirement).` : "") + reap + (can ? "" : ` You are ${this.fmt(c.total + fin - p.money)} short.`), disabled: !can },
    { v: "priority", label: `Apply with Priority (${this.fmt(cp.total)})`, detail: "Any Delay card is discarded and you draw again." + (p.noPriority ? " Not available: Priority sold out." : ""), disabled: !canPri },
    must ? { v: "leave", label: "Do not apply: leave the UK", detail: "Your Graduate visa is running out. Without this application you cannot stay." } : { v: "wait", label: "Do not apply this year", detail: deadline },
  ], { total: c.total, pri: cp.total, fin, can, canPri, last: p.idle >= 1 || strict });
  if (ch === "leave") { p.gradDeclined = true; this.leaveUK(p, "does not apply, and leaves the UK when the Graduate visa ends.", "gradExpired"); return; }
  if (ch === "wait") {
    if (strict) { p.addWait[p.stage] += 5; p.waited = 0; this.log(p, "missed the one chance at settlement: five more years.", "bad"); this.addEarnedExt(p); return; }
    if (s.cit) { this.log(p, "is settled and decides to wait before applying for citizenship."); return; }
    p.idle++;
    if (p.idle >= 2) { this.log(p, "did not apply in time: leave expires.", "bad"); yield* this.expire(p, "You did not apply in time."); }
    else this.log(p, "decides not to apply yet.");
    return;
  }
  p.idle = 0; p.mustApply = false;
  const pri = ch === "priority", cc = pri ? cp : c;
  if (p.refused && !p.freeReapply) this.sanity(p, -1);
  if (cc.note.includes("employer")) this.useKept(p, "good_employer");
  else if (cc.note.includes("charity")) this.useKept(p, "good_charity");
  this.pay(p, cc.ho - cc.ihs, pri ? "Home Office fees and Priority" : "Home Office fees", "ho");
  this.pay(p, cc.ihs, "health surcharge", "ihs");
  this.pay(p, cc.law, "lawyer", "law");
  p.oldAddress = 0; p.freeReapply = false; p.refused = false; p.noPriority = false;
  p.stats.applications++;
  this.log(p, `applies for ${s.name}${pri ? " with Priority" : ""}.`);
  if (p.out) return;
  if (p.chatbot || isBot(p)) {
    const lim = p.chatbot ? 2 : 1; p.chatbot = false;
    const r = this.d6();
    yield { type: "show", p, card: D(r, "The chatbot’s form", r <= lim ? `${lim === 2 ? "1 or 2" : "1"}: it answered a question about someone else.` : `${lim === 2 ? "3" : "2"} or more: no mistakes this time.`, r > lim, lim === 2 ? undefined : "A 1 means it answered a question about someone else.") };
    if (r <= lim) { this.log(p, `the chatbot answered a question about someone else (rolled ${r}).`, "bad"); yield* this.refused(p, { title: "Refused: the chatbot", text: "It answered a question about someone else." }); return; }
  }
  if (p.deception) { p.deception = false; this.log(p, "the application is refused for deception (the consultant’s fake document). No review or appeal.", "bad"); yield* this.refused(p, { title: "Refused: deception", text: "The consultant’s fake document.", noChallenge: true }); return; }
  yield* this.decide(p, pri);
};
// The end of a one-year master's: go home, take a Graduate visa, or switch straight to Skilled Worker.
G.studyEnd = function* (p) {
  for (let k = 0; k < 3 && !p.out; k++) {
    const c = this.appCost(p, false), can = p.money >= c.total - 1e-9;
    const opts = [
      { v: "direct", label: "Switch straight to Skilled Worker", detail: p.triedDirect ? "Nobody would sponsor you straight from your course." : "Only if an employer will sponsor you now: roll 5 or 6. If nobody will, choose again.", disabled: !!p.triedDirect },
      { v: "grad", label: `Apply for a Graduate visa (${this.fmt(c.total)})`, short: "18 months to work for anyone. It does not count towards settlement: find a sponsor and switch to Skilled Worker before it ends.", detail: `Home Office fee ${this.fmt(c.fee || 0)}, health surcharge ${this.fmt(c.ihs || 0)}, lawyer ${this.fmt(c.law)}. 18 months to work for anyone. It does not count towards settlement: find a sponsor and switch to Skilled Worker before it ends.${can ? "" : ` You are ${this.fmt(c.total - p.money)} short.`}`, disabled: !can },
      { v: "home", label: "Go home with your degree", detail: "You came to study, and you did. Most international students go home. The game ends." },
    ];
    const ch = yield* this.ask(p, "studyEnd", p.refused ? "Your Graduate visa was refused and your student leave is ending. What now?" : "Your course is over. What next?", opts);
    if (ch === "home") { this.leaveUK(p, "graduates and goes home.", "wentHome"); return "home"; }
    if (ch === "grad") return "grad";
    p.triedDirect = true;
    const r = this.d6();
    yield { type: "show", p, card: Object.assign(D(r, "Sponsored straight from your course?", r >= 5 ? "5 or 6: an employer will sponsor you now." : "Not straight away. Employers want to see you work first.", r >= 5, "You need 5 or 6."), {}) };
    if (r >= 5) {
      this.log(p, `rolls ${r}: an employer will sponsor them straight from the course.`, "good");
      p.stage = 1; p.skippedGrad = true; p.refused = false; p.sponsorFound = true; p.waited = this.waitNeeded(p); p.mustApply = true;
      yield* this.applyStep(p); return "direct";
    }
    this.log(p, `rolls ${r}: nobody will sponsor them straight from the course.`);
  }
  return "home";
};
// Earned settlement's "spotless" record: any conviction bars settlement.
G.convict = function (p) {
  const si = this.settleIdx(p);
  p.convicted = true;
  if (si >= 0 && p.stage <= si && !p.convictBar) { p.addWait[si] += 99; p.convictBar = true; p.blocked = true; this.log(p, "has a conviction: under earned settlement they can never settle.", "bad"); this.sanity(p, -2); }
};
G.expire = function* (p, why) {
  const from = this.stageOf(p).name;
  this.sanity(p, -3);
  if (!p.out) {
    if (p.stage > 0 && !this.stageOf(p).asylum) p.stage--;
    p.waited = 0; p.idle = 0; p.refused = false; p.freeReapply = false; p.pending = null; p.lapsed = true;
    this.log(p, `goes back to ${this.stageOf(p).name}.`);
  }
  if (!p.ai) { const t = `${why} Your leave has expired, so for now you are an overstayer.${p.out ? "" : ` You lose 3 Sanity and go back to ${this.stageOf(p).name === from ? "the start of " + from : this.stageOf(p).name}.`}`;
    yield { type: "show", p, card: { kind: "Bad", id: "leave_expired", title: "Your leave expires", text: t, line: t, eff: "−3 Sanity · back a stage" } }; }
};
// How often a decision goes against the applicant before lawyers and kept cards act. Home Office immigration system
// statistics, year ending September 2026 (published 26 November 2026): extensions granted 98% (work), 99% (study),
// 98% (family), 86% (family and private life); settlement 240,921 grants and 5,426 refusals; citizenship 265,052 grants
// and 13,298 refusals. Asylum: 38% granted at first decision (Free Movement, 26 November 2026). Bad lawyers add refusals on top.
G.refuseP = function (p) {
  const s = this.stageOf(p);
  if (s.asylum) return 0.86; // calibrated so about 40% are granted at first decision with the lawyer piles of 18 December 2026
  if (s.cit) return 0.03;
  if (s.settle) return 0.01;
  if (p.routeKey === "private") return 0.11;
  return 0.01;
};
// The tribunal allows about 40% of asylum appeals, so asylum appeals need a 5.
G.appealNeed = function (p) { return p.routeKey === "asylum" ? 5 : 4; };
G.decide = function* (p, pri) {
  p.applying = true;
  try { return yield* this.decide1(p, pri); } finally { p.applying = false; }
};
G.decide1 = function* (p, pri) {
  const pr = this.refuseP(p);
  let refuse = this.rand() < pr;
  for (let guard = 0; guard < 200; guard++) {
    if (p.out || this.over) return;
    const c0 = this.draw("ho");
    if (!this.possible(p, c0)) { this.discard("ho", c0); continue; }
    if ((c0.kind === "Granted" && refuse) || (c0.kind === "Refused" && !refuse) || (c0.kind === "Lawyer" && this.rand() < 0.5)) { this.discard("ho", c0); continue; }
    if (pri === "decided" && c0.kind === "Delay") { this.discard("ho", c0); continue; } // the roll said a decision is made: no delay letters
    let c = Object.assign({}, this.variant(p, c0)); // a copy: what happens to this letter must not mark the card for the next time it is drawn
    if (pri && c.kind === "Delay") c = Object.assign({}, c, { skipped: 1, eff: "Discarded by Priority · draw again" });
    else if (pri && c.id === "g_eventually") c = Object.assign({}, c, { text: "You paid for Priority. It made no visible difference. Lose 1 Sanity.", line: "You paid for Priority. It made no visible difference." });
    this.log(p, `draws Home Office: ${c.title}.`, { Granted: "good", Refused: "bad", Delay: "warn" }[c.kind] || "");
    yield { type: "show", p, card: c, deck: "Home Office", stage: this.stageOf(p).name };
    this.discard("ho", c0);
    if (c.kind === "Granted") { if (c.sanity) this.sanity(p, c.sanity); if (c.money) this.pay(p, -c.money, "correction"); this.grant(p, c); return; }
    if (c.kind === "Refused") {
      if (c.paperwork && p.lawyer.type === "Excellent") {
        if (!p.revealed) { p.crookJust = null; yield* this.reveal(p); if (yield* this.crookStops(p, c)) return; }
        c.overruled = "Your lawyer had already sent the missing document. The refusal is withdrawn: draw again.";
        this.log(p, "the Excellent lawyer had already sent the missing document: draws again.", "good"); refuse = false; continue;
      }
      if (p.prepared && !c.late) { // a refusal sent months ago: nobody is still reading the bundle
        p.prepared = false; const r = this.d6();
        yield { type: "show", p, card: D(r, p.prepEvidence ? "The evidence you sent" : "The bundle you got ready early", (p.prepYear ? (p.prepEvidence ? `You sent it in ${p.prepYear}. ` : `You got it ready in ${p.prepYear}. `) : "") + (r >= 4 ? "4 or more: the caseworker reads it and thinks again. Draw again." : "Nobody reads it. The refusal stands."), r >= 4) };
        if (r >= 4) { c.overruled = p.prepEvidence ? "Someone read the evidence you sent. The refusal is withdrawn: draw again." : "Someone read the bundle you got ready early. The refusal is withdrawn: draw again."; this.log(p, `rolls ${r}: someone reads the bundle; draws again.`, "good"); refuse = this.rand() < pr; continue; }
        this.log(p, `rolls ${r}: nobody reads the bundle.`, "bad");
      }
      yield* this.refused(p, c); return;
    }
    if (c.kind === "Delay") {
      p.stats.delays++;
      if (pri) { this.log(p, "Priority: the Delay is discarded; draws again."); continue; }
      if (p.lawyer.type === "Overworked" && !p.overworkedHit) { p.overworkedHit = true; this.log(p, "nobody at the lawyer’s office answers emails: loses 1 extra Sanity.", "bad"); this.sanity(p, -1); }
      if (c.rfe && !p.revealed && !isBot(p)) { p.crookJust = null; yield* this.reveal(p); if (yield* this.crookStops(p, c)) return; } // the card says to reveal them, so the player sees why
      if (p.out) return;
      if (c.rfe && (p.lawyer.type === "Overworked" || p.lawyer.type === "Out of their depth")) { c.res = ["REFUSED", "#c8102e", `Your lawyer is ${p.lawyer.type.toLowerCase()}. Nobody answered the request for evidence.`]; this.log(p, "the request for evidence goes unanswered: Refused.", "bad");
        yield* this.refused(p, { title: "Refused: no reply to the request for evidence", text: "" }); return;
      }
      if (c.money) this.pay(p, -c.money, "delay");
      if (c.sanity) this.sanity(p, c.sanity);
      p.pending = { turns: c.turns }; if (c.passport) p.passport = true;
      return;
    }
    if (c.kind === "Lawyer") {
      p.crookJust = null;
      const t = yield* this.reveal(p);
      if (yield* this.crookStops(p, c)) return;
      const who = t === "Chatbot" ? "You used a chatbot." : `Your lawyer is ${t.toLowerCase()}.`;
      const OK = n => { c.res = ["GRANTED", "#1f7a3a", who + (n ? " " + n : "")]; }, NO = n => { c.res = ["REFUSED", "#c8102e", who + (n ? " " + n : "")]; }, AGAIN = () => { c.res = ["NO DECISION", "#6b6f72", who + " Nothing decided: draw again."]; };
      if (c.id === "l_examined") { if (t === "Excellent") { OK(); this.grant(p, c); return; } AGAIN(); this.log(p, "nothing decided: draws again."); continue; }
      if (t === "Chatbot" && c.id === "l_citations") { NO("It cited a case that does not exist."); this.log(p, "the chatbot cited a case that does not exist: Refused.", "bad"); yield* this.refused(p, c); return; }
      if (c.id === "l_interview") { if (t === "Excellent" || t === "Overworked") { OK(); this.grant(p, c); return; } NO(); yield* this.refused(p, c); return; }
      if (c.id === "l_citations") {
        if (t === "Excellent" || t === "Overworked") { OK("Every case is real."); this.grant(p, c); return; }
        NO(t === "Out of their depth" ? "One of the cases they cited does not exist, and they are reported to their regulator." : "");
        if (t === "Out of their depth") { this.log(p, "a cited case does not exist; the lawyer is referred to their regulator.", "bad"); this.hireLawyer(p, "Cheap"); }
        yield* this.refused(p, c); return;
      }
    }
  }
};
G.grant = function (p, c) {
  p.lapsed = false; p.are = false;
  if (p.out) return;
  const s = this.stageOf(p);
  p.passport = false;
  this.log(p, `is granted ${s.asylum ? "refugee status" : s.review ? "continued protection at the safe return review" : s.cit ? "British citizenship" : s.settle ? "settlement" : s.name.replace(/^Switch to /, "a switch to ")}.`, "good");
  if (s.asylum) { p.refugeeRound = this.round; p.pendingCore = !!p.coreTarget; p.income = 0; p.jobless = true; p.moveOn = true; this.log(p, "is recognised as a refugee: 30 months’ leave and permission to work, but no job yet."); }
  if (s.graduate) { p.income = 2; this.log(p, `gets a Graduate visa and a job: saves ${this.fmt(p.income)} a year.`); }
  if (s.switchWork) { p.income = 3.5 * (p.hh > 1 ? FAMILY_SAVE : 1); p.switched = true; this.log(p, `switches to Skilled Worker: saves ${this.fmt(p.income)} a year.`); if (p.studentEarned) { const si = this.settleIdx(p); p.addWait[si] += 5; p.earnedAdd = 5; p.wantEarnedExt = true; } }
  (p.grantYears || (p.grantYears = []))[p.stage] = this.year();
  p.stage++; p.waited = 0; p.idle = 0; p.refused = false; p.freeReapply = false; p.pending = null; p.freshClaim = false; p.freshReady = false;
  if (p.wantEarnedExt) { p.wantEarnedExt = false; this.addEarnedExt(p); }
  if (p.pendingCore) { p.pendingCore = false; const add = this.settleIn(p, p.coreTarget, true); p.coreAdd = (p.coreAdd || 0) + add; this.log(p, `is on the ${p.coreTarget}-year route: Settlement in ${p.coreTarget} years.`, "bad"); }
  if (p.stage >= p.route.stages.length) {
    p.won = true; p.wonRound = this.round;
    this.winner = this.winner || p;
    this.log(p, `becomes a British citizen in ${this.year()}.`, "win");
    return;
  }
  if (c && c.extraWait && !c.alt) p.addWait[p.stage] += c.extraWait;
};
G.refused = function* (p, c) {
  p.stats.refusals++; p.passport = false; const shown = c;
  if (p.lawyer && p.lawyer.type !== "Excellent") p.askLawyer = true; // refused with a weak lawyer or a chatbot: you may change next year
  if (p.freshClaim) {
    p.freshClaim = false; const r = this.d6();
    yield { type: "show", p, card: Object.assign(D(r, "Is it a fresh claim?", r >= 3 ? "3 or more: your further submissions are accepted as a fresh claim. You can appeal." : "1 or 2: rejected as not a fresh claim. No right of appeal: only judicial review.", r >= 3, "Refused further submissions carry a right of appeal only if they are accepted as a fresh claim. You need 3 or more."), {}) };
    this.log(p, r >= 3 ? `rolls ${r}: accepted as a fresh claim, with a right of appeal.` : `rolls ${r}: rejected as not a fresh claim; judicial review only.`, r >= 3 ? "" : "bad");
    if (r < 3) c = Object.assign({}, c, { noChallenge: true });
  }
  if (!c.permanent && this.useKept(p, "good_mail")) { shown.overruled = "Cancelled: the Daily Mail journalist you kept took up your case. Granted."; this.log(p, "the Daily Mail journalist takes up the case. Refusal cancelled: Granted.", "good"); shown.regrant = true; this.grant(p, c); return; }
  p.refused = true;
  const s = this.stageOf(p);
  let challenged = false, lost = null, noLA = false, appealed = false;
  if (p.route.legalAid && p.route.challenge === "appeal" && !c.noChallenge && !s.cit && !c.permanent) {
    const r = this.d6(); noLA = r <= 2;
    yield { type: "show", p, card: Object.assign(D(r, "Legal aid merits test", noLA ? "1 or 2: your lawyer thinks your appeal has less than a 45% chance of winning. No legal aid for the appeal." : "3 or more: legal aid granted for your appeal.", !noLA, "Legal aid for an appeal needs more than a 45% chance of winning. You need 3 or more."), {}) };
    this.log(p, noLA ? `rolls ${r}: legal aid refused for the appeal (merits test).` : `rolls ${r}: legal aid granted for the appeal.`, noLA ? "bad" : "");
  }
  for (let loop = 0; loop < 4 && !p.out && !this.over && p.refused; loop++) {
    const kind = (p.route.challenge === "review" || this.isSW(p)) ? "review" : "appeal";
    const probono = this.hasKept(p, "good_probono");
    const cr = this.challengeCost(p, kind, noLA ? "private" : null), cj = this.challengeCost(p, "jr");
    const noCh = c.noChallenge || challenged, appealRight = kind === "appeal" && !c.noChallenge && !s.cit && !challenged;
    const strict = p.oneBite && s.settle, pb = probono ? " (pro bono)" : "";
    // the wording gives the fee the game actually charges: asylum seekers pay no tribunal fee
    const feeL = cr.off ? `Tribunal fee ${this.fmt(cr.off)}, lawyer ${this.fmt(cr.law)}${pb}` : cr.law ? `No tribunal fee, lawyer ${this.fmt(cr.law)}` : `No fees to pay${pb}`, feeS = cr.off ? `Fee ${this.fmt(cr.off)} + lawyer ${this.fmt(cr.law)}${pb}` : feeL;
    const opts = [s.asylum ? { v: "reapply", label: "Make a fresh claim later", detail: "You need new evidence first: each year, roll a 6, then another 6 to show it is really new. Until then you are refused, with no right to work and no support.", short: "Each year, roll 6 then 6 for new evidence. Until then: no support, no right to work." } : { v: "reapply", label: strict ? "Accept it" : "Reapply in a later year", detail: strict ? "Under the one-chance rule you cannot reapply for Settlement for five years." : `Pay the fees again (about ${this.fmt(this.appCost(p, false).total)}) and lose 1 Sanity.`, short: strict ? "No Settlement application for five years." : `Pay again (about ${this.fmt(this.appCost(p, false).total)}). −1 Sanity.` }];
    if (s.cit) opts.push({ v: "none", label: "Appeal", detail: "There is no right of appeal against a refusal of citizenship.", disabled: true });
    else if (kind === "review") opts.push({ v: "review", label: `Administrative review (${this.fmt(cr.total)})`, detail: `Home Office fee ${this.fmt(FEES.adminReview)}, lawyer ${this.fmt(cr.law)}. Takes a year. Roll 6 to win (lawyer and kept cards modify).${c.late && !challenged ? " Too late: the deadline has passed." : noCh ? " Not allowed against this refusal." : p.money < cr.total ? ` You are ${this.fmt(cr.total - p.money)} short.` : ""}`, short: `Fee ${this.fmt(FEES.adminReview)} + lawyer ${this.fmt(cr.law)}. A year. Roll 6 to win.`, disabled: noCh || p.money < cr.total });
    else opts.push({ v: "appeal", label: `Appeal to the tribunal (${this.fmt(cr.total)})`, detail: `${feeL}. Takes two years to be heard. Roll ${this.appealNeed(p)} or more to win.${c.late && !challenged ? " Too late: the deadline has passed." : noCh ? " Not allowed against this refusal." : p.money < cr.total ? ` You are ${this.fmt(cr.total - p.money)} short.` : ""}`, short: `${feeS}. Two years. Roll ${this.appealNeed(p)}+ to win.`, disabled: noCh || p.money < cr.total });
    opts.push({ v: "jr", label: `Judicial review (${this.fmt(cj.total)}, once per game)`, detail: `Court fee ${this.fmt(JR_COURT)}${p.route.legalAid ? " (legal aid pays)" : `, ${this.fmt(JR_HEARING)} more if it goes to a full hearing`}; lawyer ${this.fmt(cj.law)}. 1–3 permission refused${p.route.legalAid ? "" : ` and you pay the Home Office’s costs, ${this.fmt(JR_ADVERSE_PERM)}`}; 4–5 permission granted, then the Home Office withdraws its decision and you reapply free; 6 you win at the full hearing.${appealed ? " Not available: you have had your appeal, so the courts will not hear a judicial review as well." : appealRight ? " Not available: you have a right of appeal, so the courts expect you to use it." : ""}`, short: `Lawyer ${this.fmt(cj.law)}. Roll 1–3: permission refused${p.route.legalAid ? "" : `, you pay their costs (${this.fmt(JR_ADVERSE_PERM)})`}. 4–5: the Home Office withdraws; reapply free. 6: you win.`, disabled: appealed || appealRight || p.jrUsed || p.money < cj.total });
    if (lost && !p.coaUsed) { const cc = this.challengeCost(p, "coa"); opts.push({ v: "coa", label: `Court of Appeal (${this.fmt(cc.total)}, once per game)`, detail: `You lost your ${lost === "jr" ? "judicial review" : "appeal"}. ${cc.off ? `Court fees ${this.fmt(cc.off)}, lawyer ${this.fmt(cc.law)}` : cc.law ? `No court fees, lawyer ${this.fmt(cc.law)}` : "No fees to pay"}. Takes two years. 5–6 Granted. Otherwise you lose${p.route.legalAid ? "" : ` and pay the Home Office’s costs: ${this.fmt(COA_ADVERSE)}`}.`, short: `Two years. Roll 5–6: Granted. Otherwise you ${p.route.legalAid ? "lose" : `pay their costs (${this.fmt(COA_ADVERSE)})`}.`, disabled: p.money < cc.total }); }
    if (noLA && kind === "appeal" && !s.cit) opts.push({ v: "alone", label: "Appeal on your own (free)", detail: `No lawyer. Takes two years to be heard. Roll ${this.appealNeed(p)} or more to win, with −1 for having no representative.${c.late && !challenged ? " Too late: the deadline has passed." : noCh ? " Not allowed against this refusal." : ""}`, short: `No lawyer. Two years. Roll ${this.appealNeed(p)}+ to win, −1 without a representative.`, disabled: noCh });
    if (this.hasKept(p, "good_pal")) opts.push({ v: "pal", label: "Send your pre-action letter (£1,000)", detail: "Roll 3 or more: Granted.", disabled: p.money < 1 });
    const ch = yield* this.ask(p, "refused", "Refused. What now?", opts, { kind, noChallenge: noCh, barred: !!c.noChallenge, afterChallenge: challenged, cost: cr.total, jr: cj.total, coa: lost && !p.coaUsed ? this.challengeCost(p, "coa").total : null });
    if (ch === "reapply") {
      if (s.asylum) { yield* this.becomeARE(p, appealed); if (p.out) return; }
      if (strict || c.permanent) { p.refused = false; p.waited = 0; p.addWait[p.stage] += c.permanent ? 99 : 5; this.log(p, c.permanent ? "cannot become a citizen." : "must wait five more years before applying to settle again.", "bad"); if (c.permanent) { p.blocked = true; } else this.addEarnedExt(p); return; }
      this.log(p, "will reapply on a later turn."); return;
    }
    if (ch === "pal") {
      this.useKept(p, "good_pal"); this.pay(p, 1, "pre-action letter", "law");
      const r = this.d6(); this.log(p, `sends a pre-action letter and rolls ${r}.`);
      yield { type: "show", p, card: D(r, "Pre-action letter", r >= 3 ? "3 or more: the Home Office withdraws its decision." : "No reply.", r >= 3) };
      if (r >= 3) { this.log(p, "the Home Office withdraws the decision.", "good"); this.grant(p, c); return; }
      this.log(p, "no reply.", "bad"); continue;
    }
    if (ch === "review" || ch === "appeal" || ch === "alone") { const how = ch === "alone" ? "alone" : (noLA && ch === "appeal" ? "private" : null), ck = ch === "alone" ? "appeal" : ch; challenged = true; const r = yield* this.challenge(p, ck, how); if (r === "redecide") { p.refused = false; yield* this.decide(p, false); return; } if (r === true) { this.grant(p, c); return; } if (ck === "appeal") { lost = "appeal"; appealed = true; } continue; }
    if (ch === "jr") { p.jrUsed = true; const r = yield* this.challenge(p, "jr"); if (r === true) { this.grant(p, c); return; } if (r === "reconsider") { p.freeReapply = true; return; } lost = "jr"; continue; }
    if (ch === "coa") { p.coaUsed = true; lost = null; if ((yield* this.challenge(p, "coa")) === true) { this.grant(p, c); return; } continue; }
  }
  if (p.refused && s.asylum && !p.out) yield* this.becomeARE(p, appealed);
  if (p.refused && (p.oneBite && s.settle)) { p.refused = false; p.addWait[p.stage] += 5; p.waited = 0; this.log(p, "must wait five more years before applying to settle again.", "bad"); this.addEarnedExt(p); }
};
// Appeal rights exhausted. Asylum support (section 95) stops 21 days after appeal rights are exhausted, and a refused
// asylum seeker has no right to work (Free Movement, "Asylum support: what is available and what has changed", 17 March 2026).
// The reporting roll is a game choice, not a statistic: about a 1 in 18 chance a year of being detained and removed.
G.becomeARE = function* (p, appealed) {
  if (p.are || p.out || p.won) return;
  p.are = true; p.skip = 0; // the courts are finished with you: no "year in the courts" to come

  if (appealed) {
    const t = p.setAside ? "The Upper Tribunal set your win aside. No further appeal." : "The judge did not believe you. No further appeal.";
    yield { type: "show", p, card: { kind: "Court", id: "appeal_dismissed", title: "Appeal dismissed", text: t, line: t, eff: "−2 Sanity" } };
    this.log(p, "has no appeal left.", "bad"); this.sanity(p, -2);
    if (p.out) return;
  }
  const t2 = "You have 21 days to leave your room. You may not work.";
  yield { type: "show", p, card: { kind: "Support", id: "support_stops", title: "Your support stops", text: t2, line: t2, eff: "−1 Sanity a year" } };
  this.log(p, "is appeal rights exhausted: no support, no right to work, must report.", "bad");
};
G.areYear = function* (p) {
  const t = "No support and no right to work.";
  yield { type: "show", p, card: { kind: "Support", id: "still_no_support", title: "Still no support", text: t, line: t, eff: "−1 Sanity" } };
  this.log(p, "has no support and no right to work. Loses 1 Sanity.", "bad"); this.sanity(p, -1);
  if (p.out) return;
  const r = this.d6();
  yield { type: "show", p, card: D(r, "Reporting day", r === 1 ? "1: you are taken to a detention centre. Roll again to see whether you are removed." : "You sign the book. Nobody looks up. Back in a month.", r !== 1) };
  if (r !== 1) { this.log(p, `rolls ${r} on reporting day: signs in and goes.`); return; }
  this.log(p, "rolls 1 on reporting day: detained.", "bad");
  const r2 = this.d6();
  yield { type: "show", p, card: D(r2, "Detained", r2 <= 2 ? "1 or 2: you are removed from the UK." : "3 or more: released. Back to reporting. Lose 2 Sanity.", r2 > 2) };
  if (r2 <= 2) { this.remove(p, `rolls ${r2}: removed from the UK.`); return; }
  this.log(p, `rolls ${r2}: released. Loses 2 Sanity.`, "bad"); this.sanity(p, -2);
};
G.challengeCost = function (p, kind, how) {
  const off = p.route.legalAid && kind !== "review" ? 0 : kind === "review" ? FEES.adminReview : kind === "appeal" ? TRIBUNAL : kind === "coa" ? COA_COURT : JR_COURT;
  const law = how === "alone" || (kind !== "review" && this.hasKept(p, "good_probono")) ? 0 : how === "private" ? LAWYER_FEES.Cheap[kind] : this.lawyerFee(p, kind);
  return { total: off + law, off, law };
};
G.challenge = function* (p, kind, how) {
  p.setAside = false;
  p.stats.challenges++;
  const label = { review: "administrative review", appeal: "appeal", jr: "judicial review", coa: "Court of Appeal case" }[kind];
  p.crookJust = null;
  let t = how === "alone" ? null : yield* this.reveal(p);
  this.fxDone(); // the fees and the wait belong to the challenge, not to the lawyer's card
  if (p.out) return false;
  const cc = this.challengeCost(p, kind, how);
  let mod = how === "alone" ? -1 : 0, bot = t === "Chatbot";
  const parts = how === "alone" ? ["−1 no lawyer"] : [], sg = n => (n > 0 ? "+" : "−") + Math.abs(n);
  if (how === "alone") this.log(p, "appeals without a lawyer: −1.", "bad");
  if (kind !== "review" && this.useKept(p, "good_probono")) { mod += 2; parts.push("+2 pro bono barrister"); bot = false; this.log(p, "a pro bono barrister takes the case: no lawyer’s fees, +2.", "good"); }
  if (bot) { mod -= 1; parts.push("−1 chatbot"); this.log(p, "has a chatbot, not a representative: −1.", "bad"); }
  this.pay(p, cc.off, kind === "review" ? "review fee" : kind === "appeal" ? "tribunal fee" : "court fees", "ho");
  this.pay(p, cc.law, "lawyer", "law");
  const wait = COURT_WAIT[kind]; p.skip = wait; p.court = { kind, label };
  const lodged = kind === "review" ? "Review requested" : kind === "appeal" ? "Appeal lodged" : kind === "jr" ? "Claim issued" : "Appeal to the Court of Appeal lodged";
  const lt = `${kind === "review" ? "Decision" : "Hearing"} expected in ${this.year() + wait}. Until then, you wait.`;
  yield { type: "show", p, card: { kind: "Court", id: "court_lodged", title: lodged, text: lt, line: lt, eff: wait > 1 ? `${wait} years in the queue` : "A year in the queue" } };
  this.log(p, `${label}: lodged. ${kind === "review" ? "Decision" : "Hearing"} expected in ${this.year() + wait}.`);
  yield { type: "suspend" };
  if (p.out) return false;
  const hd = "h_" + (kind === "coa" ? "jr" : kind), drawn = [];
  let hc = this.draw(hd);
  drawn.push(hc);
  while (hc.facebook && p.routeKey !== "asylum") { hc = this.draw(hd); drawn.push(hc); }
  for (const x of drawn) this.discard(hd, x);
  if (hc.facebook) hc = Object.assign({}, hc, { mod: t === "Excellent" ? 1 : -1 });
  const costs = hc.costs && !p.route.legalAid && cc.law > 0 ? hc.costs : 0; // you only get back what you paid
  if (hc.costs && !costs) hc = Object.assign({}, hc, { text: "The government misses all of them. This time, the judge minds. The case takes another year.", eff: "+1 year" });
  this.log(p, `${label}: ${hc.title}.`, hc.mod > 0 || hc.win || hc.reconsider ? "good" : (hc.mod < 0 || hc.delay || hc.lose ? "bad" : ""));
  yield { type: "show", p, card: hc, deck: label };
  if (hc.sanity) this.sanity(p, hc.sanity);
  if (costs) this.gain(p, costs, "costs from the government");
  if (p.out) return false;
  if (hc.delay) { p.skip = hc.delay; this.log(p, `the ${label} is put off: expected in ${this.year() + hc.delay}.`, "bad"); yield { type: "suspend" }; if (p.out) return false; }
  if (hc.mod) { mod += hc.mod; parts.push(`${sg(hc.mod)} ${hc.title.charAt(0).toLowerCase() + hc.title.slice(1)}`); }
  if (p.aiGrounds) {
    p.aiGrounds = false;
    const r = this.d6();
    yield { type: "show", p, card: D(r, "Your chatbot-drafted grounds", r <= 2 ? "1 or 2: they cite a case that does not exist." : "3 or more: every case is real. This time.", r > 2) };
    if (r <= 2) { this.log(p, `the chatbot-drafted grounds cite a case that does not exist (rolled ${r}). The ${label} fails and the lawyer is referred to their regulator.`, "bad"); this.hireLawyer(p, "Cheap"); this.adverse(p, kind); return false; }
    this.log(p, `the chatbot-drafted grounds survive (rolled ${r}).`);
  }
  if (bot) {
    const r = this.d6();
    yield { type: "show", p, card: D(r, "The chatbot’s grounds", r <= 2 ? `1 or 2: they cite a case that does not exist. The ${kind === "review" ? "caseworker" : "judge"} checks.` : "3 or more: every case is real. This time.", r > 2) };
    if (r <= 2) { this.log(p, `the chatbot’s grounds cite a case that does not exist (rolled ${r}). The ${label} fails.`, "bad"); this.sanity(p, -1); this.adverse(p, kind); return false; }
    this.log(p, `the chatbot’s grounds survive (rolled ${r}).`);
  }
  if (hc.win) { this.log(p, `wins the ${label}.`, "good"); return true; }
  if (hc.lose) { this.log(p, `loses the ${label}.`, "bad"); return false; }
  if (hc.redecide) { this.log(p, "the Home Office will make a new decision.", ""); return "redecide"; }
  if (hc.reconsider) { this.log(p, "the Home Office agrees to make a new decision: reapply free next year.", "good"); return "reconsider"; }
  if (t === "Excellent") { mod += 1; parts.push("+1 Excellent lawyer"); }
  if (t === "Out of their depth") { mod -= 1; parts.push("−1 lawyer out of their depth"); }
  const target = kind === "review" ? 6 : kind === "appeal" ? this.appealNeed(p) : kind === "jr" ? 6 : 5;
  let r = this.d6();
  const tot = () => r + mod, mod0 = mod, parts0 = parts.slice();
  this.log(p, `${label}: rolls ${r}${mod ? (mod > 0 ? " +" : " ") + mod : ""} = ${tot()} (needs ${target}${kind === "jr" ? ", or 4 for a new decision" : ""}).`);
  const bonuses = [["good_fm", 1, "a Free Movement article"], ["good_neighbours", 1, "the neighbours’ letters"], ["good_guidance", 2, "the guidance says the opposite"]];
  for (const [id, b, name] of bonuses) {
    if (tot() >= target) break;
    if ((tot() + b >= target || (kind === "jr" && tot() < 4 && tot() + b >= 4)) && this.useKept(p, id)) { mod += b; parts.push(`+${b} ${name}`); this.log(p, `uses ${name}: +${b} = ${tot()}.`, "good"); }
  }
  if (tot() < target && this.useKept(p, "good_guardian")) { parts.push("re-rolled with the Guardian journalist’s help"); r = this.d6(); this.log(p, `the Guardian journalist helps: re-rolls ${r} = ${tot()}.`, "good"); }
  const res = kind === "jr" ? (tot() >= 6 ? "Permission granted, and you win at the full hearing." : tot() >= 4 ? "Permission granted. The Home Office then withdraws its decision and agrees to decide again." : "Permission refused.") : tot() >= target ? "You win." : "You lose.";
  yield { type: "show", p, card: Object.assign(D(r, label.charAt(0).toUpperCase() + label.slice(1), `Rolled ${r}${mod ? (mod > 0 ? " +" : " −") + Math.abs(mod) : ""}${mod ? " = " + tot() : ""}${parts.length ? ` (${parts.join(", ")})` : ""}. ${kind === "jr" ? "" : `You needed ${target}. `}${res}`, tot() >= target || (kind === "jr" && tot() >= 4), kind === "jr" ? `1–3 permission refused; 4–5 permission granted, then the Home Office withdraws its decision; 6 you win at the full hearing. Your total modifier from your lawyer, the hearing and any help: ${mod0 > 0 ? "+" + mod0 : mod0 < 0 ? "−" + Math.abs(mod0) : "0"}.` : `You need ${target} or more. Your total modifier from your lawyer, the hearing and any help: ${mod0 > 0 ? "+" + mod0 : mod0 < 0 ? "−" + Math.abs(mod0) : "0"}.${p.kept.some(c => ["good_fm", "good_neighbours", "good_guidance", "good_guardian"].includes(c.id)) ? " A card you hold may help." : ""}`), { calc: { kind, target, mod0, mod, parts0, parts, total: tot(), res } }) };
  if (tot() >= target) {
    this.log(p, `wins the ${label}.`, "good");
    if (kind === "jr" && !p.route.legalAid) this.pay(p, JR_HEARING, "court fee for the full hearing", "ho");
    if (hc.forgot) {
      p.skip = 1; p.court = { kind: "won", label: "Home Office to notice" };
      const wt = `Nobody has told the Home Office. Expect to hear in ${this.year() + 1}.`;
      yield { type: "show", p, card: { kind: "Court", id: "court_forgot", title: "You won", text: wt, line: wt, eff: "+1 year" } };
      this.log(p, "won, but the Home Office has not noticed: one more year.", "bad");
      yield { type: "suspend" };
      if (p.out) return false;
    }
    if (hc.hoAppeal) {
      p.skip = 1; p.court = { kind: "appeal", label: "Home Office’s appeal" };
      const ht = `The Upper Tribunal hears it in ${this.year() + 1}. Until then, you wait.`;
      yield { type: "show", p, card: { kind: "Court", id: "court_hoappeal", title: "The Home Office appeals", text: ht, line: ht, eff: "A year in the queue" } };
      yield { type: "suspend" };
      if (p.out) return false;
      const r2 = this.d6();
      yield { type: "show", p, card: D(r2, "The Home Office’s appeal", r2 <= 2 ? "1 or 2: the Upper Tribunal sets your win aside." : "3 or more: your win stands.", r2 > 2) };
      this.log(p, `the Home Office appeals to the Upper Tribunal and rolls ${r2}.`, r2 <= 2 ? "bad" : "good");
      if (r2 <= 2) { this.log(p, "the Upper Tribunal sets the decision aside. Refused again.", "bad"); p.setAside = true; return false; }
    }
    return true;
  }
  if (kind === "jr" && tot() >= 4) { this.log(p, "permission granted; the Home Office then withdraws its decision: reapply free next year.", "good"); return "reconsider"; }
  this.log(p, `loses the ${label}.`, "bad");
  this.adverse(p, kind);
  return false;
};
G.adverse = function (p, kind, forced) {
  if (p.route.legalAid && (kind === "jr" || kind === "coa")) { this.log(p, "is legally aided, so is protected from paying the Home Office’s costs."); return; }
  if (kind === "coa") { this.log(p, `must pay the Home Office’s costs of the Court of Appeal case: ${this.fmt(COA_ADVERSE)}.`, "bad"); this.pay(p, COA_ADVERSE, "Home Office’s costs", "law"); return; }
  if (kind !== "jr") return;
  { this.log(p, `permission refused on the papers. Pays the Home Office’s costs of its acknowledgment of service: ${this.fmt(JR_ADVERSE_PERM)}.`, "bad"); this.pay(p, JR_ADVERSE_PERM, "Home Office’s costs", "law"); }
};

G.rule = function* (c, again) {
  const ps = this.inPlay();
  const unsettled = q => { const si = this.settleIdx(q); return si >= 0 && q.stage <= si; };
  // v.oldRules is for tests/outcomes.js only: the policies are switched off, the mishaps are not
  if (this.v.oldRules && ["rule_earned", "rule_earned2", "rule_english", "rule_character", "rule_ihs", "rule_fees", "rule_finreq"].includes(c.id)) return;
  switch (c.id) {
    case "rule_earned":
      if (!again) { this.v.years += this.v.extendBy; this.v.extendedIn = this.year(); this.log(null, `The game is extended by ${this.v.extendBy} years: it now ends in ${this.v.firstYear + this.v.years - 1}.`, "rule"); }
      for (const q of ps) {
        if (q.routeKey === "student" && !q.switched) { q.studentEarned = true; this.log(q, "will be on the ten-year route once they switch, unless they earn enough.", "bad"); continue; }
        if (this.isSW(q) && unsettled(q) && !q.earnedAdd && q.pending && q.stage === this.settleIdx(q)) {
          q.earnedDeferred = true; this.log(q, "had already applied to settle: the application is decided under the old rules.");
          if (!q.ai) { const t = "You applied to settle before the change. An application already made is decided under the rules in force when it was made."; yield { type: "show", p: q, card: { kind: "Transitional", id: "earned_pending", title: "Your application is already in", text: t, line: t, eff: "No extra years for this application · if it is refused, the next one is under the new rules" } }; }
          continue;
        }
        if (this.isSW(q) && unsettled(q) && !q.earnedAdd) { const r = this.d6(); if (!q.ai) yield { type: "show", p: q, card: D(r, "Do you earn £50,271?", r >= 5 ? "5 or 6: yes. Five years still, but one chance to apply." : "No. Five more years before Settlement.", r >= 5) }; if (r >= 5) { q.oneBite = true; this.log(q, `rolls ${r}: earns over £50,271. Five years still, but one chance only.`); } else { q.addWait[this.settleIdx(q)] += 5; q.earnedAdd = 5; this.log(q, `rolls ${r}: ten-year route. Five more years before Settlement.`, "bad"); this.addEarnedExt(q); } }
      }
      break;
    case "rule_onebite": for (const q of ps) if (this.isSW(q) || q.routeKey === "student") q.oneBite = true; break;
    case "rule_earned2":
      this.earned2Done = true;
      for (const q of ps) {
        if (q.routeKey === "asylum" && unsettled(q)) {
          q.coreTarget = q.irregular ? 30 : 20;
          if (q.stage === 0) { this.log(q, `will need ${q.coreTarget} years from any grant of refugee status.`, "bad"); continue; }
          const add = this.settleIn(q, q.coreTarget - (this.round - (q.refugeeRound || this.round)));
          q.coreAdd = (q.coreAdd || 0) + add; q.pwsAsked = false;
          this.log(q, `${q.irregular ? "arrived irregularly: 30" : "20"}-year route. ${add} more years before Settlement.`, "bad");
        } else if (q.routeKey === "private" && q.overstayed && unsettled(q)) {
          const add = this.settleIn(q, 20 - (this.round - 1));
          q.coreAdd = (q.coreAdd || 0) + add;
          this.log(q, `once overstayed: 20-year route. ${add} more years before Settlement.`, "bad");
        }
      }
      break;
    case "rule_character": for (const q of ps) if (q.routeKey === "asylum" && q.irregular) { q.noCitizenship = true; this.log(q, "arrived irregularly: citizenship will be refused.", "bad"); } break;
    case "rule_ihs": this.ihsIdx *= 1.66; break;
    case "rule_fees": this.feeIdx *= 1.10; break;
    case "rule_finreq": this.finreq = 10; break;
    case "rule_english":
      for (const q of ps) if (unsettled(q) && q.routeKey !== "asylum") { this.pay(q, 0.3 * q.payers, "English test"); this.sanity(q, -1); if (!q.out && this.d6() === 1) { q.addWait[this.settleIdx(q)] += 1; this.log(q, "fails the test: one more year.", "bad"); } }
      break;
    case "rule_visit":
      for (const q of ps) {
        const r = this.d6();
        if (!q.ai) yield { type: "show", p: q, card: D(r, "Is it your country?", r === 1 ? "1: yes. Your mother cannot visit. Lose 2 Sanity." : "2 or more: not this time.", r > 1) };
        if (r === 1) { this.log(q, "rolls 1: visit visas are suspended for their country. Loses 2 Sanity.", "bad"); this.sanity(q, -2); }
      }
      break;
    case "rule_sponsor": for (const q of ps) if (this.isSW(q)) { const r = this.d6(); if (!q.ai) yield { type: "show", p: q, card: D(r, "Your employer’s licence", r <= 2 ? "1 or 2: revoked." : "3 or more: safe, for now.", r > 2) }; if (r <= 2) { q.sponsorDue = this.round; this.log(q, `rolls ${r}: their employer loses its licence.`, "bad"); } } break;
    case "rule_deleted": { const keys = Object.keys(this.routes); this.deletedRoute = keys[Math.floor(this.rand() * keys.length)]; this.log(null, `The ${this.routes[this.deletedRoute].name} route is deleted by mistake until next year.`, "rule"); break; }
    case "rule_soc": case "rule_whitepaper": for (const q of ps) this.sanity(q, -1); break;
    case "rule_reshuffle": {
      const r = this.d6(), prev = this.prevRule, hh = this.inPlay().find(q => !q.ai);
      if (hh) yield { type: "show", p: hh, shared: true, card: D(r, "Ministerial reshuffle", !prev ? "Nothing has changed yet, so there is nothing to reverse." : r <= 3 ? `1 to 3: “${prev.title}” is reversed.` : `4 to 6: “${prev.title}” happens again.`, r <= 3, "1 to 3 reverses the last rule change; 4 to 6 repeats it.") };
      if (!prev) { this.log(null, `Reshuffle: rolls ${r}, but nothing has changed yet.`, "rule"); break; }
      if (r <= 3) {
        const freed = prev.id === "rule_earned" ? this.inPlay().filter(q => !q.ai && ((q.earnedAdd && q.stage <= this.settleIdx(q)) || (q.routeKey === "student" && q.studentEarned))) : [];
        this.log(null, `Reshuffle: rolls ${r}. “${prev.title}” is reversed.`, "rule"); this.reverse(prev);
        for (const q of freed) { const t = q.routeKey === "student" && !q.switched ? "Earned settlement is reversed, so the ten-year route no longer applies to you. The game stays five years longer." : "Earned settlement is reversed. Your five extra years before Settlement are gone. The game stays five years longer.";
          yield { type: "show", p: q, card: { kind: "Reshuffle", id: "earned_reversed", title: "Back to five years", text: t, line: t,
            eff: q.routeKey === "student" && !q.switched ? "Off the ten-year route" : "The 5 extra years before Settlement are removed" } }; }
      }
      else { this.log(null, `Reshuffle: rolls ${r}. “${prev.title}” happens again.`, "rule"); yield* this.rule(prev, true); }
      break;
    }
    default: break;
  }
  if (!["rule_reshuffle", "rule_concession", "rule_consult", "rule_tough", "rule_typo"].includes(c.id)) this.prevRule = c;
};
G.reverse = function (c) {
  const ps = this.inPlay();
  switch (c.id) {
    case "rule_earned": for (const q of ps) { q.earnedDeferred = false; if (q.convictBar) { q.addWait[this.settleIdx(q)] -= 99; q.convictBar = false; q.blocked = false; this.log(q, "the conviction no longer bars settlement.", "good"); } if (q.earnedAdd && q.stage <= this.settleIdx(q)) { this.dropEarnedExt(q); q.addWait[this.settleIdx(q)] = Math.max(0, q.addWait[this.settleIdx(q)] - q.earnedAdd); q.earnedAdd = 0; } q.studentEarned = false; q.oneBite = false; } break;
    case "rule_onebite": for (const q of ps) q.oneBite = false; break;
    case "rule_earned2": this.earned2Done = false; for (const q of ps) { q.coreTarget = 0; if (q.coreAdd && q.stage <= this.settleIdx(q)) { q.addWait[this.settleIdx(q)] = Math.max(0, q.addWait[this.settleIdx(q)] - q.coreAdd); q.coreAdd = 0; } } break;
    case "rule_character": for (const q of ps) q.noCitizenship = false; break;
    case "rule_ihs": this.ihsIdx /= 1.66; break;
    case "rule_fees": this.log(null, "Fees never come down.", "rule"); break;
    case "rule_finreq": this.finreq = 5; break;
    default: break;
  }
};

G.life = function* (p, c, alt, shown) {
  shown = shown || {}; p.lastShort = null;
  yield* this.life0(p, c, alt, shown);
  if (p.lastShort) { shown.note = (shown.note ? shown.note + " " : "") + `You could not pay ${this.fmt(p.lastShort.amt)} of it, so you lose ${p.lastShort.s} more Sanity instead.`; p.lastShort = null; }
};
G.life0 = function* (p, c, alt, shown) {
  if (alt) {
    this.discard("life", c);
    if (c.id === "bad_funeral" || c.id === "bad_rent") { const d = c.id === "bad_funeral" ? -3 : -1; this.log(p, `loses ${-d} Sanity.`, "bad"); this.sanity(p, d); }
    else this.log(p, "nothing happens.");
    return;
  }
  if (c.id === "good_employer" && !(this.isSW(p) || p.routeKey === "gt")) { this.discard("life", c); this.gain(p, 1, c.title); return; }
  if (c.keep) { p.kept.push(c); if (c.sanity) this.sanity(p, c.sanity); return; }
  this.discard("life", c);
  if (c.money > 0) this.gain(p, c.money, c.title);
  if (c.money < 0) this.pay(p, -c.money, c.title.replace(/^(The|A|An|Your) /, "").replace(/^./, x => /[A-Z]{2}/.test(c.title.replace(/^(The|A|An|Your) /, "").slice(0, 2)) ? x : x.toLowerCase()));
  if (c.sanity) this.sanity(p, c.sanity);
  if (c.noIncome) { p.noIncome += c.noIncome; p.noIncomeWhy = `After “${c.title}”, your wages stopped.`; shown.note = (shown.note ? shown.note + " " : "") + "Next year: no wages."; }
  switch (c.id) {
    case "bad_riot": {
      const asy = p.routeKey === "asylum", r = this.d6(), hit = asy ? r <= 3 : r === 1;
      yield { type: "show", p, card: D(r, "Are you caught up in it?", hit ? (asy && p.stage === 0 ? "Yes. Rioters set fire to the hotel you are housed in. You are moved to another one, 200 miles away. Lose 3 Sanity." : "Yes. Your home is attacked. You hide in the attic until the police arrive, then move out. Lose £2,000 and 3 Sanity.") : (asy ? "4 or more: not this time. Lose 1 Sanity." : "2 or more: not this time. Lose 1 Sanity."), !hit, asy ? "Asylum seekers and refugees are caught up on 1 to 3." : "You are caught up on a 1.") };
      if (hit) { if (!(asy && p.stage === 0)) this.pay(p, 2, "moving after the riots"); this.sanity(p, -3); this.log(p, "is caught up in racist riots: loses 3 Sanity.", "bad"); }
      else { this.sanity(p, -1); this.log(p, "watches the riots on the news: loses 1 Sanity."); }
      break;
    }
    case "bad_anygood": { const t = yield* this.reveal(p); if (t === "Out of their depth" || t === "Overworked") { shown.note = `Your lawyer is ${t.toLowerCase()}. Sorting out the mess costs you.`; if (!p.route.legalAid) this.pay(p, 1, "sorting out the mess"); this.sanity(p, -2); } else shown.note = `Your lawyer is ${t.toLowerCase()}. You misread an email.`; break; }
    case "bad_closes": this.hireLawyer(p, "Cheap"); this.log(p, `finds a new ${p.route.legalAid ? "legal aid" : "Cheap"} lawyer (unrevealed).`); break;
    case "bad_portal": this.pay(p, 1, "payment portal"); p.refunds.push({ round: this.round + 2, amt: 1 }); break;
    case "bad_priority": p.noPriority = true; break;
    case "bad_sponsor": if (this.isSW(p)) { p.sponsorDue = this.round + 1; this.log(p, "must find a new sponsor by the end of next year.", "bad"); } else this.sanity(p, -1); break;
    case "bad_funeral": {
      if (p.passport) { this.log(p, "cannot go: the Home Office has their passport. Loses 3 Sanity.", "bad"); this.sanity(p, -3); break; }
      const fsi = this.settleIdx(p);
      if (fsi >= 0 && p.stage > fsi) {
        const ch0 = yield* this.ask(p, "funeral", "Family funeral abroad. Do you go?", [
          { v: "go", label: "Go (£1,500)", detail: "You are settled, so a short trip is safe." },
          { v: "stay", label: "Stay", detail: "Lose 3 Sanity." }]);
        if (ch0 === "go") { this.pay(p, 1.5, "travel"); this.log(p, "goes to the funeral."); } else { this.log(p, "stays: loses 3 Sanity.", "bad"); this.sanity(p, -3); }
        break;
      }
      const ch = yield* this.ask(p, "funeral", "Family funeral abroad. Do you go?", [
        { v: "go", label: "Go (£1,500)", detail: "Then roll: on a 1 you exceed the absence limit and add 2 wait years before Settlement." },
        { v: "stay", label: "Stay", detail: "Lose 3 Sanity." }]);
      if (ch === "go") { this.pay(p, 1.5, "travel"); const r = this.d6(); this.log(p, `goes to the funeral and rolls ${r}.`); yield { type: "show", p, card: D(r, "Days abroad", r === 1 ? "1: you exceed the absence limit." : "You are back within the limit.", r > 1) }; if (r === 1) { const si = this.settleIdx(p); if (si >= 0 && p.stage <= si) p.addWait[si] += 2; this.log(p, "exceeds the absence limit: two more years before Settlement.", "bad"); } }
      else { this.log(p, "stays: loses 3 Sanity.", "bad"); this.sanity(p, -3); }
      break;
    }
    case "bad_oldaddress": p.oldAddress = 1; break;
    case "bad_ets": {
      const pile = p.lawyer ? p.lawyer.pile : "Cheap", cost = LAWYER_FEES[pile].appeal + TRIBUNAL;
      const ch = yield* this.ask(p, "ets", "Accused of cheating on your English test. What do you do?", [
        { v: "appeal", label: `Make a human rights claim and appeal (${this.fmt(cost)})`, detail: "Two years of your life. Roll 4 or more and the judge believes you; your lawyer counts. Lose, and you are removed.", disabled: p.money < cost },
        { v: "leave", label: "Leave the UK", detail: "The game ends. You never see the evidence." }]);
      if (ch !== "appeal") { this.leaveUK(p, "accused of cheating on an English test, leaves the UK rather than fight it.", "leftAccused"); break; }
      this.pay(p, cost - TRIBUNAL, "lawyer", "law"); this.pay(p, TRIBUNAL, "tribunal fee", "ho");
      const t = yield* this.reveal(p); if (p.out) break;
      const mod = t === "Excellent" ? 1 : (t === "Out of their depth" || t === "Chatbot") ? -1 : 0, r = this.d6(), ok = r + mod >= 4;
      yield { type: "show", p, card: Object.assign(D(r, "Did you cheat?", ok ? `Rolled ${r}${mod ? (mod > 0 ? " +1" : " −1") : ""}. The judge believes you sat the test yourself. The Home Office withdraws the allegation. It has taken two years.` : `Rolled ${r}${mod ? (mod > 0 ? " +1" : " −1") : ""}. The judge prefers the Home Office’s generic evidence. You are removed from the UK.`, ok, `You need 4 or more for the judge to believe you.${mod ? ` Your lawyer: ${mod > 0 ? "+1" : "−1"}.` : ""}`), { calc: { kind: "ets", target: 4, mod0: mod, mod, parts0: mod ? [`${mod > 0 ? "+1" : "−1"} your lawyer`] : [], parts: mod ? [`${mod > 0 ? "+1" : "−1"} your lawyer`] : [], total: r + mod, res: ok ? "The judge believes you sat the test yourself. The Home Office withdraws the allegation. It has taken two years." : "The judge prefers the Home Office’s generic evidence. You are removed from the UK." } }) };
      if (ok) { p.skip += 2; this.log(p, `wins the appeal (rolled ${r}): the cheating allegation is withdrawn after two years.`, "good"); }
      else this.remove(p, `loses the appeal (rolled ${r}) and is removed from the UK.`);
      break;
    }
    case "bad_referred": { const t = yield* this.reveal(p); shown.note = t === "Out of their depth" ? `It is your lawyer’s firm. You find a new ${p.route.legalAid ? "legal aid" : "Cheap"} lawyer.` : `Not your lawyer’s firm. Relief.`; if (t === "Out of their depth") { this.hireLawyer(p, "Cheap"); this.sanity(p, -1); this.log(p, `it is their firm: new ${p.route.legalAid ? "legal aid" : "Cheap"} lawyer, −1 Sanity.`, "bad"); } else { this.sanity(p, 1); this.log(p, "it is another firm. +1 Sanity.", "good"); } break; }
    case "bad_nrpf": if (p.routeKey === "asylum" && p.stage === 0) this.sanity(p, -1); else { this.pay(p, 3, "lost job"); this.sanity(p, -1); } break;
    case "bad_legalaid": if (p.route.legalAid) { this.hireLawyer(p, "Cheap"); this.log(p, "gets a new legal aid lawyer (unrevealed)."); } else this.pay(p, 0.5, "lawyer’s fee rise"); break;
    case "good_payrise": if (this.isSW(p) && p.earnedAdd && p.stage <= this.settleIdx(p)) { this.dropEarnedExt(p); p.addWait[this.settleIdx(p)] = Math.max(0, p.addWait[this.settleIdx(p)] - p.earnedAdd); p.earnedAdd = 0; this.log(p, "now earns over £50,271: back on the five-year route.", "good"); } else if (p.routeKey === "student" && p.studentEarned) { p.studentEarned = false; } else this.gain(p, 3); break;
    default: break;
  }
  if (c.id === "ch_ai_lawyer" && p.route.legalAid) { p.aiGrounds = true; this.log(p, "the legal aid firm will draft the next grounds with AI."); return; } // no choice: nobody asks a legal aid client
  if (c.options) {
    const opts = c.options.map((o, k) => ({ v: String(k), label: o[0], detail: o[1] }));
    // a choice that costs money says so when you cannot afford it: the shortfall costs Sanity (see G.pay)
    const LIFE_COST = { ch_agent: [2], ch_court: [0.3, 1.5] };
    (LIFE_COST[c.id] || []).forEach((amt, k) => { const short = amt - p.money; if (short > 1e-9 && opts[k]) { const s = Math.min(3, Math.ceil(short - 1e-9)); opts[k].detail = `You are ${this.fmt(short)} short: this will cost you ${s} Sanity. ` + opts[k].detail; } });
    const ch = +(yield* this.ask(p, "life:" + c.id, c.title, opts));
    this.log(p, `chooses: ${opts[ch].label}.`);
    if (shown && !shown.note) shown.note = "You chose: " + opts[ch].label.replace(/\s*\([^)]*\)$/, "") + ".";
    switch (c.id + ":" + ch) {
      case "ch_ai_lawyer:0": if (!p.route.legalAid) this.gain(p, 1, "the lower lawyer’s quote"); p.aiGrounds = true; break;
      case "ch_chatbot:0": p.chatbot = true; break;
      case "ch_chatbot:1": this.sanity(p, -1); break;
      case "ch_court:0": this.pay(p, 0.3, "magistrates’ fine"); this.convict(p); break;
      case "ch_court:1": {
        this.pay(p, 1.5, "criminal defence lawyer", "law");
        const r = this.d6();
        yield { type: "show", p, card: (D(r, "Not guilty?", r >= 4 ? "4 or more: not guilty. Your record stays clean." : "Convicted. Fined £600, and you can never settle on this route.", r >= 4, "You need 4 or more.")) };
        if (r >= 4) this.log(p, `rolls ${r}: found not guilty.`, "good");
        else { this.log(p, `rolls ${r}: convicted.`, "bad"); this.pay(p, 0.6, "magistrates’ fine"); this.convict(p); }
        break;
      }
      case "ch_overtime:0": this.gain(p, 3, "overtime"); this.sanity(p, -1); break;
      case "ch_overtime:1": this.sanity(p, 1); break;
      case "ch_agent:0": {
        this.pay(p, 2, "a “guaranteed visa” consultant"); this.sanity(p, -1);
        const r = this.d6(), fake = r <= 2;
        yield { type: "show", p, card: D(r, "What did they do?", fake ? "They sent the Home Office a fake document in your name. Your next application will be refused for deception, with no appeal. Nobody can guarantee a visa." : "Nothing. Their number no longer works. The £2,000 has gone. Nobody can guarantee a visa.", !fake, "A 1 or 2 means they sent a fake document in your name.") };
        if (fake) { p.deception = true; this.log(p, `rolls ${r}: the consultant sent a fake document; the next application will be refused for deception.`, "bad"); }
        else this.log(p, `rolls ${r}: the consultant vanishes with the money.`, "bad");
        break;
      }
    }
  }
};

// ------------------------------------------------------------------ computer players
function aiChoose(g, req) {
  const p = req.p, pol = p.policy || {};
  const en = req.options.filter(o => !o.disabled).map(o => o.v);
  const has = v => en.includes(v);
  switch (req.key) {
    case "lawyer0": return pol.pile || "Cheap";
    case "life:leave": return g.rand() < (pol.leave != null ? pol.leave : LEAVE_RATE[p.routeKey] || 0) ? "go" : "stay";
    case "studyEnd":
      if (!p.homeDecided) { p.homeDecided = true; if (g.rand() < (pol.goHome != null ? pol.goHome : GO_HOME_RATE)) return "home"; }
      return has("direct") ? "direct" : has("grad") ? "grad" : "home";
    case "changeLawyer": return (pol.switchBad && p.lawyer.type === "Out of their depth") ? "Cheap" : "keep";
    case "apply": if (has("priority") && pol.priority !== false && p.money >= req.info.pri + req.info.fin + 3) return "priority"; return has("apply") ? "apply" : "wait";
    case "refused":
      if (has("pal")) return "pal";
      if (has("appeal")) return "appeal";
      if (has("alone")) return "alone";
      if (has("review")) return "review";
      if (pol.jr !== false && has("jr") && !req.info.afterChallenge && p.money >= req.info.jr + JR_HEARING + JR_ADVERSE_PERM) return "jr";
      if (pol.coa !== false && has("coa") && p.money >= req.info.coa + COA_ADVERSE) return "coa";
      return "reapply";
    case "delay": return p.sanity > 4 ? "letter" : "wait";
    case "quiet": if (p.sanity <= 5 && has("rest")) return "rest"; if (has("pal") && p.money > 4) return "pal"; if (has("prep") && p.money > 6) return "prep"; return has("job") ? "job" : has("shifts") && g.feeShort(p) > 0 ? "shifts" : has("volunteer") ? "volunteer" : "help";
    case "pws": return pol.stayCore ? "stay" : "switch";
    case "funeral": return p.money >= 1.5 ? "go" : "stay";
    case "ets": return has("appeal") ? "appeal" : "leave";
    case "life:ch_ai_lawyer": return pol.trustAI ? "0" : "1";
    case "life:ch_chatbot": return pol.trustAI ? "0" : (p.sanity > 4 ? "1" : "0");
    case "life:ch_court": return p.money >= 3 ? "1" : "0";
    case "life:ch_overtime": return p.sanity >= 5 ? "0" : "1";
    case "life:ch_agent": return "1";
  }
  return en[0];
}
// What the route would cost and when it would end if every application were granted first time, with no rule changes,
// no delays and only the yearly fee rise: the starting lawyer, the same household.
// A family's fee for one stage: every member pays, except that the two children register as British for the child fee.
G.stageFee = function (p, s) {
  const f = s.fee || 0;
  if (s.cit && p.hh > 1) return f * (p.payers - 2) + FEES.natzChild * 2;
  return f * p.payers;
};
G.bestCase = function (p) {
  let r = 0, total = 0;
  p.route.stages.forEach((s, i) => {
    r += s.wait + 1;
    if (!s.free) total += this.stageFee(p, s) * Math.pow(1 + ANNUAL_RISE, r - 1) + (s.ihs || 0) * this.ihsPerYear(p);
    const pile = p.stats.startPile || "Cheap";
    if (!(p.route.legalAid && (s.asylum || s.review))) total += LAWYER_FEES[pile].app * (p.hh > 1 ? 1.5 : 1);
  });
  return { total, year: this.v.firstYear + r - 1 };
};
G.waitSum = function (p) { return p.addWait.reduce((a, b) => a + Math.min(b, 50), 0) + (p.skip || 0) + p.route.stages.reduce((a, s) => a + (s.earnedExt ? s.wait + 1 : 0), 0); }; // an inserted earned-settlement extension counts as added wait
G.fxDone = function () {
  const t = this.fxT; if (!t) return; this.fxT = null;
  const p = t.p, f = t.ev.fx;
  f.money = Math.round((p.money - t.money) * 1000) / 1000; f.sanity = p.sanity - t.sanity; f.years = this.waitSum(p) - t.wait;
  f.out = p.out && !t.out; f.won = p.won && !t.won; f.done = true;
};
G.advance = function (answer) {
  let res = this.gen.next(answer);
  while (!res.done) {
    const req = res.value;
    if (req.type === "suspend") { this.suspendLeak = (this.suspendLeak || 0) + 1; res = this.gen.next(); continue; }
    if (req.type !== "ask" || !(String(req.key).startsWith("life:") || req.key === "ets" || req.key === "funeral")) this.fxDone();
    if (req.type === "show" && req.p && !req.p.ai) { req.fx = {}; this.fxT = { ev: req, p: req.p, money: req.p.money, sanity: req.p.sanity, wait: this.waitSum(req.p), out: req.p.out, won: req.p.won }; }
    if (req.type === "ask") { if (req.p.ai || req.p.auto) { res = this.gen.next(aiChoose(this, req)); continue; } return req; }
    if ((req.type === "show" || req.type === "turnStart" || req.type === "turnEnd" || req.type === "intro") && req.p && !req.p.ai && !req.p.auto && !this.headless) return req;
    res = this.gen.next();
  }
  return null;
};

const D_TITLE = {};
// Short card wording (approved 16 December 2026): one line plus effect labels, shown in place of the full text.
const SHORT = {"r_email": ["The email went to an inbox only your old adviser can open. That counts.", "Too late for a review or appeal · judicial review or reapply"], "rule_visit": ["Your mother was coming to stay. Her government has annoyed ours.", "Everyone rolls · 1: −2 Sanity"], "g_quick": ["Nobody can explain why this one was quick.", "+1 Sanity"], "g_plain1": ["A normal grant. Read it twice anyway.", "Move to your next stage"], "g_misspelt": ["Your name is misspelt on your status.", "−£500 · −1 Sanity"], "g_eventually": ["After eleven months.", "−1 Sanity"], "g_someone": ["Addressed to another person. The grant is yours.", ""], "g_shorter": ["For less time than you paid for.", "+1 wait year before your next stage"], "g_mp": ["The next day, your MP is told it is being considered.", ""], "g_nrpf": ["No recourse to public funds. You weren’t planning to claim any.", ""], "g_biometrics": ["Your biometrics were “reused”. Nobody says what that means.", ""], "g_ai_lowrisk": ["A triage tool says you are “low risk”. Nobody knows why.", ""], "r_evidence": ["The evidence is on page 3 of your bundle.", ""], "r_wrongrules": ["The caseworker used the Rules from two years ago.", ""], "r_question": ["You didn’t answer a question that isn’t on the form.", ""], "r_format": ["The caseworker couldn’t open your PDF.", ""], "r_identity": ["The letter gives someone else’s name and nationality.", ""], "r_genuine": ["Partners: you met online, so it is “not genuine”. Everyone else: your reasons are “not credible”.", ""], "r_nhs": ["An NHS invoice you were never sent.", ""], "r_stamp": ["Your online bank statements had no bank stamp on every page. The caseworker could have asked for them. They didn’t.", ""], "r_ai_summary": ["Asylum: an AI summary gave the wrong country. Nobody read the transcript. Everyone else: an AI summary misread your bank statements. Nobody read them.", ""], "d_straight": ["Your application “is not straightforward”.", "−1 Sanity · decision next year"], "d_security": ["Nobody will say which ones.", "−1 Sanity · decision next year"], "d_passport": ["And they are keeping it.", "−1 Sanity · decision next year · no funeral abroad until decided"], "d_biometrics": ["The system was down at your appointment.", "−£300 · −1 Sanity · decision next year"], "d_standard": ["“We aim to decide within 8 weeks.”", "Decision in two years"], "d_rfe": ["It went to your spam folder.", "Decision next year · Overworked or Out of their depth: Refused instead"], "d_newsystem": ["Your case is moving to a new AI-assisted platform.", "Decision in two years"], "l_examined": ["So, who prepared it?", "Reveal your lawyer · Excellent: Granted · anyone else: draw again"], "l_interview": ["Your lawyer comes too.", "Reveal your lawyer · Excellent or Overworked: Granted · Out of their depth: Refused"], "l_citations": ["Are the cases real?", "Reveal your lawyer · Out of their depth: a case doesn’t exist, Refused, lawyer reported · Excellent or Overworked: Granted"], "good_guardian": ["Your lawyer knows one.", "Keep: re-roll one challenge"], "good_mail": ["Your lawyer knows one. Even better.", "Keep: cancel one Refused card, you are Granted"], "good_mp": ["Four months later: your application is being considered.", "+1 Sanity: someone listened"], "bad_riot": ["A mob attacks migrants’ homes, as in Ballymena in 2025.", "Roll · caught up (1–3 if seeking or granted asylum, else 1): −£2,000 · −3 Sanity · otherwise −1 Sanity"], "bad_riot_lawyer": ["A list of lawyers’ offices to attack circulates online, as in 2024.", "−1 Sanity"], "good_probono": ["Brilliant, and free.", "Keep: next appeal or judicial review free of lawyer’s fees · +2 to that roll"], "good_guidance": ["The Home Office’s own guidance contradicts your refusal.", "Keep: +2 to one challenge"], "good_fm": ["It describes your exact problem.", "+1 Sanity · Keep: +1 to one roll"], "good_pal": ["Sometimes the threat is enough.", "Keep: after a refusal, pay £1,000 and roll 3+: Granted"], "good_promotion": ["Well deserved. Your sponsor is delighted.", "+£5,000"], "good_fundraise": ["Bake sales, a crowdfunder, a whip-round at the mosque, church or temple.", "+£3,000 · +1 Sanity"], "good_quiet": ["Nothing happens. Enjoy it while it lasts.", "+1 Sanity"], "good_employer": ["A rare and generous employer.", "Keep · Skilled Worker, switched Student, Global Talent: next fee and surcharge paid · everyone else: +£1,000"], "good_charity": ["Not the surcharge, though.", "Keep: next Home Office fee paid"], "good_payrise": ["Enough to count. For now.", "Skilled Workers and switched Students: earned settlement years removed · everyone else: +£3,000"], "good_lifetest": ["You now know the height of a building you will never visit.", "+1 Sanity"], "good_neighbours": ["Forty letters saying what a good neighbour you are.", "Keep: +1 to one challenge"], "bad_gp": ["To register. It doesn’t have to.", "−1 Sanity"], "bad_dvla": ["A status check went wrong.", "−£500 · −1 Sanity"], "bad_anygood": ["Something has gone wrong with your file.", "Reveal your lawyer · Out of their depth or Overworked: −£1,000 · −2 Sanity · Excellent: you misread an email"], "bad_closes": ["Legal aid rates finally finished it off.", "Lose your lawyer unseen · draw a new Cheap one"], "bad_portal": ["It took your money twice.", "−£1,000 now · refunded the year after next"], "bad_biometrics": ["The nearest slot is 200 miles away.", "−£300 · −1 Sanity"], "bad_priority": ["At 9:04am.", "No Priority on your next application"], "bad_sponsor": ["Find a new sponsor, fast.", "Skilled Workers: miss next income and pay £1,000, or leave expires · everyone else: −1 Sanity"], "bad_rent": ["Your landlord won’t renew.", "−£2,000 · −1 Sanity"], "bad_bank": ["After an immigration status check.", "−1 Sanity · miss your next income"], "bad_3c": ["Your leave carried on while you waited. Your employer sacked you anyway.", "Miss your next income"], "bad_evisa": ["At the airport.", "−2 Sanity"], "bad_evisa_photo": ["Your right to work check shows another person’s photo.", "−1 Sanity · miss your next income"], "bad_funeral": ["Do you go?", "Go: −£1,500, roll 1: too long abroad, +2 years · Stay: −3 Sanity"], "bad_oldaddress": ["The Home Office wrote to where you lived three years ago.", "Next application +£1,000"], "bad_ets": ["Voice software says someone else sat your English test. You can’t see the evidence.", "Leave the UK, or make a human rights claim and appeal"], "bad_col": ["Everything costs more. Your visa costs much more.", "−£2,000"], "bad_referred": ["A tribunal finds chatbot-invented cases and reports a firm.", "Reveal your lawyer · Out of their depth: it’s yours, new Cheap lawyer, −1 Sanity · anyone else: +1 Sanity from relief"], "bad_nrpf": ["No recourse to public funds, so no Universal Credit.", "−£3,000 · −1 Sanity · asylum seekers: −1 Sanity only"], "bad_legalaid": ["Another firm gives up legal aid work.", "Asylum: new Cheap lawyer · everyone else: lawyer’s fees up, −£500"], "ch_ai_lawyer": ["A lower quote, if a free chatbot drafts your grounds.", "You choose"], "ch_chatbot": ["It offers to fill in your next form for you.", "You choose"], "ch_overtime": ["Your manager asks who wants extra shifts.", "You choose"], "ch_agent": ["“100% guaranteed approval.”", "You choose"], "rule_earned": ["Five years becomes ten.", "Skilled Workers not yet settled: roll 5–6, you earn £50,271, one chance to apply · otherwise +5 years · game extended to 15 years"], "rule_earned2": ["Thirty years. Really.", "Refugees: 20 years to settle, 30 if they arrived irregularly · refugees in work may switch to Protection Work and Study and settle ten years after the switch · ever overstayed: 20 years · ten-year long residence closes · partners and Global Talent: no change"], "rule_character": ["Entered illegally? Citizenship will normally be refused.", "Asylum players who arrived irregularly: Citizenship refused"], "rule_ihs": ["As in 2024.", "Health surcharge +66% from now on"], "rule_fees": ["Because they can.", "Every Home Office fee +10%"], "rule_finreq": ["As in 2024, when it went from £18,600 to £29,000.", "Partners need £10,000 in hand, not £5,000"], "rule_english": ["Made in March 2026, for applications from 26 March 2027.", "Not yet settled (except refugees): −£300 · −1 Sanity · roll a 1 and you fail: +1 year before Settlement"], "rule_sponsor": ["The inspectors are out.", "Skilled Workers roll · 1–2: sponsor loses licence: miss next income and pay £1,000, or leave expires"], "rule_deleted": ["As transit visitors were in March 2026. Back next year.", "Roll for a route: nobody on it can apply this year"], "rule_soc": ["Thursday afternoon, 400 pages. Lawyers lose Sanity too, but don’t count.", "Everyone −1 Sanity"], "rule_reshuffle": ["New minister, new priorities.", "Roll · 1–3: the last rule change is reversed · 4–6: it happens again"], "rule_concession": ["For applications made before last Tuesday.", "Nobody qualifies"], "rule_consult": ["Is the system fair and firm? Response in eight months.", "Nothing yet"], "rule_whitepaper": ["It promises to restore order and control.", "Everyone −1 Sanity"], "rule_tough": ["On the radio.", "Nothing happens"], "rule_typo": ["It fixes last time’s mistakes and makes three new ones.", "Nothing happens"], "g_plain2": ["A normal grant. Read it twice anyway.", "Move to your next stage"]};
const SHORT_H = {"The Home Office forgets to appeal": ["It finds out it lost when your lawyer asks where your visa is.", "Roll as normal · if you win, +1 year"], "All 4,000 pages of your Facebook": ["The judge would like to know which ones matter.", "Excellent lawyer: +1 to your roll · anyone else: −1"], "The secret policy": ["There was a rule. For nine years, nobody wrote it down.", "+2 to your roll"], "Deadlines are for other people": ["The government misses all of them. This time, the judge minds.", "+1 year · £2,000 of your costs back"], "The judge has read the bundle": ["All of it.", "+2 to your roll"], "The presenting officer didn’t turn up": ["Nobody defends the refusal letter.", "+1 to your roll"], "Your appeal is listed in 14 months": ["Bring a book.", "+1 year"], "The interpreter speaks another dialect": ["Your evidence comes out differently.", "−1 to your roll"], "Withdrawn the day before the hearing": ["The Home Office will decide again.", "−1 Sanity · new Home Office decision"], "The presenting officer concedes": ["They read the file at the door.", "You win without rolling"], "The video link fails": ["Twice. Adjourned.", "+1 year · −1 Sanity"], "The judge decides a point nobody argued": ["You find out from the decision.", "−2 to your roll"], "The Home Office appeals": ["If you win, they take it to the Upper Tribunal.", "+1 year · they win on 1–2"], "An ordinary hearing": ["The judge listens.", "Roll as normal"], "Administrative review queue": ["Reviews take over 12 months.", "+1 year"], "The reviewer sits next to the caseworker": ["They agree with each other.", "−1 to your roll"], "Decision maintained": ["The reviewer ticks the box.", "You lose without rolling"], "The mistake is obvious": ["Even to the Home Office.", "+2 to your roll"], "A review": ["Someone reads it.", "Roll as normal"], "The Home Office settles": ["The day before its deadline.", "Reapply free next year"], "An irritated judge": ["Not with you, for once.", "+1 to your roll"], "“Totally without merit”": ["The judge doesn’t think much of your grounds.", "−2 to your roll"], "The court is backlogged": ["Of course it is.", "+1 year"], "Listed for hearing": ["At last.", "Roll as normal"]};
for (const c of [...HOME_OFFICE, ...LIFE, ...RULES]) if (SHORT[c.id]) { if (c.title && D_TITLE[c.id]) c.title = D_TITLE[c.id]; c.line = SHORT[c.id][0]; c.eff = SHORT[c.id][1]; }
for (const k in HEARINGS) for (const c of HEARINGS[k]) if (SHORT_H[c.title]) { c.line = SHORT_H[c.title][0]; c.eff = SHORT_H[c.title][1]; }
const api = { LEAVE_OFFERS, LEAVE_RATE, GO_HOME_RATE, CHATBOT, HEARINGS, Game, ROUTES, HOME_OFFICE, LIFE, RULES, LAWYERS_CHEAP, LAWYERS_EXPENSIVE, LAWYER_FEES, FEES, IHS, TRIBUNAL, PRIORITY, JR_COURT, JR_HEARING, JR_ADVERSE_PERM, JR_ADVERSE_FULL, COA_COURT, COA_ADVERSE, ANNUAL_RISE, VARIANT, lawyerEffectText, aiChoose };
if (typeof module !== "undefined" && module.exports) module.exports = api; else root.LTR = api;
})(this);
