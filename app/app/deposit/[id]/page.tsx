export default async function Deposit({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <main className="wrap"><header className="top"><div className="brand">BOW TO PLATES</div><h1>Deposit</h1></header>
    <section className="chat" style={{ padding: 20 }}><p>Quote <b>{id}</b> was approved by Abraham.</p><p>A 50% deposit holds your date. <b>This is a demo page, so no real payment is taken.</b> In production this step opens the Stripe payment link.</p><a className="btn ok" href="/">Back to chat</a></section></main>;
}
