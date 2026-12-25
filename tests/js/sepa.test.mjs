import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";

import {
    checkXmlWellFormed,
    generateSepaXml,
    intToDecimalStr,
    makeSepaId,
    sepaClean,
    transliterate,
} from "../../docs/js/sepa.js";
import { setLocale, t } from "../../docs/js/i18n.js";

beforeEach(() => setLocale("en"));

function deterministicRandom() {
    let i = 0;
    return () => String(i++).padStart(12, "a");
}

test("intToDecimalStr rechnet ganzzahlig in Cent", () => {
    assert.equal(intToDecimalStr(0), "0.00");
    assert.equal(intToDecimalStr(5), "0.05");
    assert.equal(intToDecimalStr(50), "0.50");
    assert.equal(intToDecimalStr(100), "1.00");
    assert.equal(intToDecimalStr(123456), "1234.56");
    assert.equal(intToDecimalStr(99999999999), "999999999.99");
});

test("Transliteration und SEPA-Bereinigung", () => {
    assert.equal(
        transliterate("Müller & Söhne <KG>"),
        "Muller & Sohne <KG>"
    );
    assert.equal(transliterate("Straße Ærø Œuvre Łódź"), "Strasse AEro OEuvre Lodz");
    assert.equal(transliterate("Preis: 5 €"), "Preis: 5 EUR");
    assert.equal(transliterate("A\u00a0B"), "A B");
    assert.equal(transliterate("A😀B"), "AB");
    assert.equal(transliterate("Привет, Иван"), "Privet, Ivan");
    assert.equal(transliterate("Κώστας Γειά"), "Kostas Geia");
    assert.equal(transliterate("Ёж"), "Iozh");
    assert.equal(transliterate("中文"), "");
    assert.equal(
        sepaClean("Müller & Söhne <KG>", 70),
        "Muller & Sohne <KG>"
    );
    const long = "ä".repeat(80);
    assert.equal(Array.from(sepaClean(long, 70)).length, 70);
    assert.equal(sepaClean(long, 70), "a".repeat(70));
});

test("makeSepaId entfernt Sonderzeichen und kürzt", () => {
    assert.equal(makeSepaId("Max Mustermann", "0123456789ab"), "MaxMustermann-0123456789ab");
    assert.equal(
        makeSepaId(sepaClean("Müller & Söhne <KG>", 70), "0123456789ab"),
        "MullerSohneKG-0123456789ab"
    );
    const long = makeSepaId("A".repeat(30), "0123456789ab");
    assert.equal(long, "A".repeat(22) + "-0123456789ab");
});

test("generateSepaXml erzeugt pain.001.001.03 in sepaxml-Struktur", () => {
    const sender = {
        name: "Müller & Söhne <KG>",
        iban: "DE14621656389698315367",
        bic: "PBNKDEFF",
    };
    const payments = [
        {
            name: "Müller & Söhne <KG>",
            IBAN: "DE14621656389698315367",
            BIC: "PBNKDEFF",
            amount: 123456,
            description: "Miete Dezember",
            execution_date: "2026-12-25",
        },
        {
            name: "Eva Beispiel",
            IBAN: "NL46HWQO9773240303",
            amount: 2000,
            description: "Zahlung",
            execution_date: "2026-12-25",
        },
    ];
    const xml = generateSepaXml(sender, payments, {
        now: new Date(2026, 11, 25, 13, 31, 46),
        randomHex: deterministicRandom(),
    });

    assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?><Document '));
    assert.ok(xml.includes(
        'xmlns="urn:iso:std:iso:20022:tech:xsd:pain.001.001.03" ' +
        'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"'
    ));
    assert.ok(xml.includes("<MsgId>20261225013146-aaaaaaaaaaa0</MsgId>"));
    assert.ok(xml.includes("<CreDtTm>2026-12-25T13:31:46</CreDtTm>"));
    assert.ok(xml.includes("<NbOfTxs>2</NbOfTxs>"));
    assert.ok(xml.includes("<CtrlSum>1254.56</CtrlSum>"));
    assert.ok(xml.includes("<InitgPty><Nm>Muller &amp; Sohne &lt;KG&gt;</Nm></InitgPty>"));
    assert.ok(xml.includes(
        "<PmtInfId>MullerSohneKG-aaaaaaaaaaa1</PmtInfId>"
    ));
    assert.ok(xml.includes("<PmtMtd>TRF</PmtMtd>"));
    assert.ok(xml.includes("<BtchBookg>true</BtchBookg>"));
    assert.ok(xml.includes("<NbOfTxs>2</NbOfTxs><CtrlSum>1254.56</CtrlSum>"));
    assert.ok(xml.includes("<PmtTpInf><SvcLvl><Cd>SEPA</Cd></SvcLvl></PmtTpInf>"));
    assert.ok(xml.includes("<ReqdExctnDt>2026-12-25</ReqdExctnDt>"));
    assert.ok(xml.includes("<Dbtr><Nm>Muller &amp; Sohne &lt;KG&gt;</Nm></Dbtr>"));
    assert.ok(xml.includes("<DbtrAcct><Id><IBAN>DE14621656389698315367</IBAN></Id></DbtrAcct>"));
    assert.ok(xml.includes("<DbtrAgt><FinInstnId><BIC>PBNKDEFF</BIC></FinInstnId></DbtrAgt>"));
    assert.ok(xml.includes("<ChrgBr>SLEV</ChrgBr>"));

    assert.ok(xml.includes(
        "<CdtTrfTxInf><PmtId><EndToEndId>NOTPROVIDED</EndToEndId></PmtId>" +
        '<Amt><InstdAmt Ccy="EUR">1234.56</InstdAmt></Amt>' +
        "<CdtrAgt><FinInstnId><BIC>PBNKDEFF</BIC></FinInstnId></CdtrAgt>" +
        "<Cdtr><Nm>Muller &amp; Sohne &lt;KG&gt;</Nm></Cdtr>" +
        "<CdtrAcct><Id><IBAN>DE14621656389698315367</IBAN></Id></CdtrAcct>" +
        "<RmtInf><Ustrd>Miete Dezember</Ustrd></RmtInf></CdtTrfTxInf>"
    ));
    assert.ok(xml.includes(
        "<CdtTrfTxInf><PmtId><EndToEndId>NOTPROVIDED</EndToEndId></PmtId>" +
        '<Amt><InstdAmt Ccy="EUR">20.00</InstdAmt></Amt>' +
        "<Cdtr><Nm>Eva Beispiel</Nm></Cdtr>" +
        "<CdtrAcct><Id><IBAN>NL46HWQO9773240303</IBAN></Id></CdtrAcct>" +
        "<RmtInf><Ustrd>Zahlung</Ustrd></RmtInf></CdtTrfTxInf>"
    ));
    // Ohne BIC wird kein leeres <CdtrAgt>-Element erzeugt.
    const secondTx = xml.split("<CdtTrfTxInf>")[2];
    assert.ok(!secondTx.includes("<CdtrAgt>"));
    assert.ok(xml.endsWith("</CstmrCdtTrfInitn></Document>"));
});

test("generateSepaXml bündelt nach Ausführungsdatum", () => {
    const xml = generateSepaXml(
        { name: "Absender", iban: "DE14621656389698315367", bic: "PBNKDEFF" },
        [
            { name: "A", IBAN: "DE14621656389698315367", amount: 100, description: "x", execution_date: "2026-12-25" },
            { name: "B", IBAN: "DE14621656389698315367", amount: 200, description: "y", execution_date: "2026-12-26" },
        ],
        { now: new Date(2026, 11, 25, 0, 5, 6), randomHex: deterministicRandom() }
    );
    assert.equal((xml.match(/<PmtInf>/g) || []).length, 2);
    assert.ok(xml.includes("<MsgId>20261225120506-aaaaaaaaaaa0</MsgId>"));
    assert.ok(xml.includes("<ReqdExctnDt>2026-12-25</ReqdExctnDt>"));
    assert.ok(xml.includes("<ReqdExctnDt>2026-12-26</ReqdExctnDt>"));
    assert.ok(xml.includes("<CtrlSum>3.00</CtrlSum>"));
});

test("checkXmlWellFormed akzeptiert gültiges XML und lehnt Parserfehler ab", () => {
    const validRoot = {
        localName: "Document",
        namespaceURI: "urn:iso:std:iso:20022:tech:xsd:pain.001.001.03",
    };
    const validParser = class {
        parseFromString() {
            return {
                documentElement: validRoot,
                getElementsByTagNameNS() {
                    return [];
                },
            };
        }
    };
    assert.equal(checkXmlWellFormed("<Document/>", validParser), true);
    assert.equal(checkXmlWellFormed("<Document/>", undefined), true);

    const malformedParser = class {
        parseFromString() {
            return {
                documentElement: { localName: "parsererror", namespaceURI: "" },
                getElementsByTagNameNS() {
                    return [{ localName: "parsererror" }];
                },
            };
        }
    };
    assert.throws(
        () => checkXmlWellFormed("<kaputt>", malformedParser),
        { message: t("sepa.xmlMalformed") }
    );
    const wrongRootParser = class {
        parseFromString() {
            return {
                documentElement: { localName: "Other", namespaceURI: "urn:x" },
                getElementsByTagNameNS() {
                    return [];
                },
            };
        }
    };
    assert.throws(
        () => checkXmlWellFormed("<Other/>", wrongRootParser),
        { message: t("sepa.xmlMalformed") }
    );
});

test("generateSepaXml lehnt fehlende oder leere Werte ab", () => {
    const sender = { name: "Absender", iban: "DE14621656389698315367", bic: "PBNKDEFF" };
    assert.throws(() => generateSepaXml(sender, []), { message: t("sepa.noPayments") });
    assert.throws(() => generateSepaXml(
        { ...sender, name: "😀" },
        [{ name: "A", IBAN: "DE14621656389698315367", amount: 100, description: "x", execution_date: "2026-12-25" }]
    ), { message: t("sepa.senderNameEmpty") });
    assert.throws(() => generateSepaXml(
        sender,
        [{ name: "😀", IBAN: "DE14621656389698315367", amount: 100, description: "x", execution_date: "2026-12-25" }]
    ), { message: t("sepa.recipientNameEmpty") });
    assert.throws(() => generateSepaXml(
        sender,
        [{ name: "A", IBAN: "DE14621656389698315367", amount: 100, description: "😀", execution_date: "2026-12-25" }]
    ), { message: t("sepa.descriptionEmpty") });

    setLocale("de");
    assert.throws(() => generateSepaXml(sender, []), /Keine gültigen Zahlungen/);
    assert.throws(() => generateSepaXml(
        { ...sender, name: "😀" },
        [{ name: "A", IBAN: "DE14621656389698315367", amount: 100, description: "x", execution_date: "2026-12-25" }]
    ), /Überweisenden/);
    setLocale("en");
});
