/**
 * Local stand-in for the parts of Paystack's REST API the app calls
 * (initialize, verify, charge_authorization, refund), so end-to-end tests
 * run the real payment code without the network. Plus two control routes for
 * tests: POST /__pay/<reference> completes a checkout as a customer would,
 * and GET /__tx/<reference> reads a transaction. Not a substitute for
 * testing against Paystack's test mode before going live.
 */
import http from "node:http";
import type { AddressInfo } from "node:net";

type Tx = Record<string, unknown> & { id: number; reference: string; amount: number; status: string };

export async function startPaystackStub(secretKey: string) {
  const txs = new Map<string, Tx>();
  let seq = 7000;
  const AUTH = { authorization_code: "AUTH_e2e_secret", reusable: true, channel: "card", last4: "4081", brand: "visa", exp_month: "12", exp_year: "2030" };
  const send = (res: http.ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(body));
  };
  const server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const url = new URL(req.url ?? "/", "http://stub");
      const body = (raw ? JSON.parse(raw) : {}) as Record<string, unknown>;
      if (url.pathname.startsWith("/__pay/")) {
        const tx = txs.get(decodeURIComponent(url.pathname.slice(7)));
        if (!tx) return send(res, 404, {});
        Object.assign(tx, { status: "success", gateway_response: "Successful", paid_at: new Date().toISOString(), authorization: { ...AUTH } }, body);
        return send(res, 200, tx);
      }
      if (url.pathname.startsWith("/__tx/")) {
        const tx = txs.get(decodeURIComponent(url.pathname.slice(6)));
        return tx ? send(res, 200, tx) : send(res, 404, {});
      }
      if (req.headers.authorization !== `Bearer ${secretKey}`) return send(res, 401, { status: false, message: "Invalid key" });
      if (url.pathname === "/transaction/initialize") {
        const ref = String(body.reference);
        if (txs.has(ref)) return send(res, 400, { status: false, message: "Duplicate Transaction Reference" });
        txs.set(ref, { id: seq++, reference: ref, amount: Number(body.amount), currency: "NGN", status: "abandoned", channel: "card", metadata: body.metadata, customer: { email: body.email } });
        return send(res, 200, { status: true, message: "Authorization URL created", data: { authorization_url: `https://checkout.paystack.com/${ref}`, access_code: `ac_${ref}`, reference: ref } });
      }
      if (url.pathname.startsWith("/transaction/verify/")) {
        const tx = txs.get(decodeURIComponent(url.pathname.split("/").pop() ?? ""));
        return tx ? send(res, 200, { status: true, message: "Verification successful", data: tx }) : send(res, 404, { status: false, message: "Transaction reference not found" });
      }
      if (url.pathname === "/transaction/charge_authorization") {
        const tx: Tx = { id: seq++, reference: String(body.reference), amount: Number(body.amount), currency: "NGN", status: "success", channel: "card", gateway_response: "Approved", paid_at: new Date().toISOString(), authorization: { ...AUTH }, customer: { email: body.email } };
        txs.set(tx.reference, tx);
        return send(res, 200, { status: true, message: "Charge attempted", data: tx });
      }
      if (url.pathname === "/bank") return send(res, 200, { status: true, message: "Banks retrieved", data: [{ name: "Access Bank", code: "044", active: true, type: "nuban", currency: "NGN", supports_transfer: true }, { name: "Guaranty Trust Bank", code: "058", active: true, type: "nuban", currency: "NGN", supports_transfer: true }] });
      if (url.pathname === "/refund") return send(res, 200, { status: true, message: "Refund has been queued", data: { id: seq++, status: "pending", amount: body.amount, transaction: { reference: body.transaction } } });
      send(res, 404, { status: false, message: "Not found" });
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}`, close: () => new Promise<void>((r) => server.close(() => r())) };
}
