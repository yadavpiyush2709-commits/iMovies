import React, { useEffect, useMemo, useState } from "react";
import QRCode from "qrcode";
import { jsPDF } from "jspdf";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import {
  cancelDirectoryBooking,
  confirmDirectoryBooking,
  fetchDirectoryBooking,
  fetchDirectoryBookings,
  fetchDirectorySeats,
  lockDirectorySeats,
  releaseDirectorySeats,
} from "../services/cinemaDirectoryBookingApi";

const STEPS = ["Showtime", "Seats", "Checkout", "Confirmation"];

function formatBookingDate(value) {
  const date = new Date(`${value}T12:00:00+05:30`);
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat("en-IN", {
      timeZone: "Asia/Kolkata",
      dateStyle: "long",
    }).format(date);
}

export async function createDirectoryTicketPdf(booking) {
  const qrDataUrl = await QRCode.toDataURL(JSON.stringify({
    reference: booking.bookingNumber,
    issuer: "Tesseract Films application",
    externalEntryValidity: false,
  }), {
    errorCorrectionLevel: "M",
    margin: 1,
    width: 240,
    color: { dark: "#111214", light: "#ffffff" },
  });
  const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a5" });
  pdf.setFillColor(10, 11, 13);
  pdf.rect(0, 0, 148, 210, "F");
  pdf.setTextColor(243, 241, 238);
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(18);
  pdf.text("TESSERACT FILMS", 14, 18);
  pdf.setFontSize(9);
  pdf.setTextColor(220, 183, 117);
  pdf.text("APPLICATION BOOKING REFERENCE · ESTIMATED PRICING", 14, 25);
  pdf.setDrawColor(73, 72, 70);
  pdf.line(14, 31, 134, 31);
  pdf.addImage(qrDataUrl, "PNG", 94, 40, 40, 40);
  pdf.setTextColor(243, 241, 238);
  pdf.setFontSize(13);
  pdf.text(booking.movie.title, 14, 44, { maxWidth: 75 });
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(9);
  pdf.setTextColor(188, 186, 183);
  const rows = [
    ["Booking reference", booking.bookingNumber],
    ["Cinema", booking.venue.name],
    ["Address", `${booking.venue.addressLine}, ${booking.venue.area}, ${booking.venue.city} ${booking.venue.postalCode}`],
    ["Date and time", `${formatBookingDate(booking.scheduleDate)} · ${booking.timeOfDay} IST`],
    ["Language / format", `${booking.language} · ${booking.format}`],
    ["Seats", booking.seats.map((seat) => `${seat.code} (${seat.category})`).join(", ")],
  ];
  let y = 57;
  for (const [label, value] of rows) {
    pdf.setTextColor(220, 183, 117);
    pdf.text(label.toUpperCase(), 14, y);
    pdf.setTextColor(235, 233, 230);
    const lines = pdf.splitTextToSize(String(value), 115);
    pdf.text(lines, 14, y + 5);
    y += Math.max(12, lines.length * 4 + 8);
  }
  pdf.setDrawColor(73, 72, 70);
  pdf.line(14, y, 134, y);
  y += 9;
  for (const [label, amount] of [
    ["Tickets", booking.subtotal],
    ["Convenience fee", booking.convenienceFee],
    ["Tax", booking.tax],
    ["Estimated total", booking.totalAmount],
  ]) {
    pdf.setTextColor(235, 233, 230);
    pdf.text(label, 14, y);
    pdf.text(`INR ${Number(amount).toFixed(2)}`, 134, y, { align: "right" });
    y += 7;
  }
  pdf.setTextColor(220, 183, 117);
  pdf.setFontSize(8);
  pdf.text("NOT A CINEMA-ISSUED TICKET. NO PAYMENT WAS COLLECTED.", 14, 193);
  pdf.setTextColor(165, 163, 160);
  pdf.text("This application reference does not guarantee real-world entry or a cinema reservation.", 14, 199, { maxWidth: 120 });
  return { pdfBytes: pdf.output("arraybuffer"), qrDataUrl };
}

async function downloadTicket(booking) {
  const { pdfBytes } = await createDirectoryTicketPdf(booking);
  const blob = new Blob([pdfBytes], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${booking.bookingNumber}.pdf`;
  document.body.appendChild(anchor);
  try {
    anchor.click();
  } finally {
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

function BookingProgress({ active }) {
  return (
    <ol className="directory-booking-progress">
      {STEPS.map((step, index) => (
        <li className={index <= active ? "is-current" : ""} key={step}>
          <span>{index + 1}</span>{step}
        </li>
      ))}
    </ol>
  );
}

function BookingNotice() {
  return (
    <aside className="directory-disclaimer">
      <strong>Application booking · estimated price · no payment collected</strong>
      <span>Seat layout and reservations are managed by this application only. This is not a cinema-issued ticket or real-world entry confirmation.</span>
    </aside>
  );
}

export function CinemaDirectoryBookingPage({ token, onRequireLogin }) {
  const { showtimeKey } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const [inventory, setInventory] = useState(null);
  const [selectedSeats, setSelectedSeats] = useState([]);
  const [hold, setHold] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [timeLeft, setTimeLeft] = useState(0);

  async function loadSeats() {
    setLoading(true);
    setError("");
    try {
      const data = await fetchDirectorySeats(showtimeKey);
      setInventory(data);
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadSeats(); }, [showtimeKey]);

  useEffect(() => {
    if (!hold?.expiresAt) return undefined;
    const updateTime = () => {
      const remaining = Math.max(0, Math.ceil((Date.parse(hold.expiresAt) - Date.now()) / 1000));
      setTimeLeft(remaining);
      if (!remaining) {
        setHold(null);
        setSelectedSeats([]);
        setNotice("Your seat hold expired. Refresh availability and choose seats again.");
        loadSeats();
      }
    };
    updateTime();
    const timer = window.setInterval(updateTime, 1000);
    return () => window.clearInterval(timer);
  }, [hold?.expiresAt]);

  const seatRows = useMemo(() => {
    const rows = new Map();
    for (const seat of inventory?.seats || []) {
      if (!rows.has(seat.row)) rows.set(seat.row, []);
      rows.get(seat.row).push(seat);
    }
    return [...rows.entries()];
  }, [inventory]);
  const selectedDetails = selectedSeats
    .map((code) => inventory?.seats.find((seat) => seat.code === code))
    .filter(Boolean);
  const subtotal = selectedDetails.reduce((sum, seat) =>
    sum + inventory.pricing.categories[seat.category].unitPrice, 0);
  const convenienceFee = Math.round((
    inventory?.pricing?.convenienceFeeFlat +
    subtotal * inventory?.pricing?.convenienceFeeRate
  ) * 100) / 100;
  const tax = Math.round((
    subtotal + convenienceFee
  ) * (inventory?.pricing?.taxRate || 0) * 100) / 100;
  const total = subtotal + convenienceFee + tax;

  function toggleSeat(seat) {
    if (!token) {
      onRequireLogin?.(`${location.pathname}${location.search}`);
      return;
    }
    if (hold || seat.status !== "available") return;
    setSelectedSeats((current) => current.includes(seat.code)
      ? current.filter((code) => code !== seat.code)
      : current.length < 8 ? [...current, seat.code] : current);
    setError("");
  }

  async function holdSeats() {
    if (!token) {
      onRequireLogin?.(`${location.pathname}${location.search}`);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await lockDirectorySeats(showtimeKey, selectedSeats, token);
      setHold(result);
      setNotice("");
      await loadSeats();
    } catch (lockError) {
      setError(lockError.message);
      setSelectedSeats([]);
      await loadSeats();
    } finally {
      setBusy(false);
    }
  }

  async function confirmBooking() {
    if (!hold) return;
    setBusy(true);
    setError("");
    try {
      const result = await confirmDirectoryBooking({
        showtimeKey,
        lockId: hold.lockId,
        seatCodes: hold.seatCodes,
      }, token);
      navigate(`/cinema-directory/confirmation/${encodeURIComponent(result.booking.bookingNumber)}`);
    } catch (confirmError) {
      setError(confirmError.message);
      setHold(null);
      await loadSeats();
    } finally {
      setBusy(false);
    }
  }

  async function releaseHold() {
    if (!hold) return;
    setBusy(true);
    setError("");
    try {
      await releaseDirectorySeats(showtimeKey, hold.lockId, token);
      setHold(null);
      setSelectedSeats([]);
      await loadSeats();
    } catch (releaseError) {
      setError(releaseError.message);
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <main className="theatre-page"><p className="theatre-state">Loading seat layout...</p></main>;
  if (error && !inventory) return <main className="theatre-page"><p className="theatre-state is-error" role="alert">{error}</p></main>;
  if (!inventory) return <main className="theatre-page"><p className="theatre-state">This showtime is unavailable.</p></main>;
  const show = inventory.showtime;
  return (
    <main className="theatre-page directory-booking-page">
      <Link className="text-button" to={`/cinema-directory/${show.venue.slug || show.venue.name}`}>← Cinema details</Link>
      <header className="theatre-page-heading">
        <span className="section-kicker">APPLICATION BOOKING</span>
        <h1>Select your <em>seats.</em></h1>
        <p>{show.movie.title} · {show.venue.name} · {formatBookingDate(show.scheduleDate)} · {show.timeOfDay} IST</p>
        <p>{show.language} · {show.format}</p>
      </header>
      <BookingProgress active={hold ? 2 : 1} />
      <BookingNotice />
      {!token && (
        <p className="theatre-service-error" role="alert">
          Sign in to reserve seats. <Link to={`/sign-in?returnTo=${encodeURIComponent(location.pathname)}`}>Sign in</Link>
        </p>
      )}
      {notice && <p className="inline-notice" role="status">{notice}</p>}
      {error && <p className="theatre-service-error" role="alert">{error}</p>}
      <div className="directory-booking-layout">
        <section className="directory-seat-panel">
          <div className="directory-screen">SCREEN</div>
          <div className="directory-seat-legend">
            <span><i className="is-available" />Available</span>
            <span><i className="is-selected" />Selected</span>
            <span><i className="is-held" />Held</span>
            <span><i className="is-occupied" />Reserved</span>
          </div>
          <div className="directory-seat-map" aria-label="Interactive seat map">
            {seatRows.map(([row, seats]) => (
              <div className="directory-seat-row" key={row}>
                <span className="directory-row-label">{row}</span>
                {seats.map((seat) => {
                  const selected = selectedSeats.includes(seat.code) || hold?.seatCodes.includes(seat.code);
                  return (
                    <button
                      type="button"
                      key={seat.code}
                      disabled={seat.status !== "available" || Boolean(hold)}
                      className={`directory-seat ${seat.category} ${seat.status} ${selected ? "selected" : ""}`}
                      onClick={() => toggleSeat(seat)}
                      aria-label={`${seat.code}, ${seat.category}, ${seat.status}`}
                      title={`${seat.code} · ${seat.category} · ₹${inventory.pricing.categories[seat.category].unitPrice} estimated`}
                    />
                  );
                })}
                <span className="directory-row-label">{row}</span>
              </div>
            ))}
          </div>
          <p className="directory-seat-caption">Layout and availability are managed by this application; they are not supplied by the cinema.</p>
        </section>
        <aside className="directory-order-panel">
          <h2>Order summary</h2>
          <p>{show.movie.title}</p>
          <p>{show.venue.name}<br />{show.venue.addressLine}, {show.venue.area}, {show.venue.city} {show.venue.postalCode}</p>
          <p>{formatBookingDate(show.scheduleDate)} · {show.timeOfDay} IST</p>
          <p>{show.language} · {show.format}</p>
          <h3>Selected seats</h3>
          <p>{selectedDetails.length ? selectedDetails.map((seat) => `${seat.code} · ${seat.category}`).join(", ") : "Choose seats from the layout."}</p>
          {selectedDetails.length > 0 && (
            <div className="directory-price-breakdown">
              <span>Tickets <b>₹{subtotal.toFixed(2)}</b></span>
              <span>Estimated convenience fee <b>₹{convenienceFee.toFixed(2)}</b></span>
              <span>Tax <b>₹{tax.toFixed(2)}</b></span>
              <strong>Estimated total <b>₹{total.toFixed(2)}</b></strong>
            </div>
          )}
          <p className="directory-price-note">{inventory.pricing.priceLabel}</p>
          {hold ? (
            <>
              <p className="directory-hold-timer" role="status">Seats held for {Math.floor(timeLeft / 60)}:{String(timeLeft % 60).padStart(2, "0")}</p>
              <button type="button" className="button button-primary" disabled={busy || !timeLeft} onClick={confirmBooking}>
                {busy ? "Confirming..." : "Confirm application booking"}
              </button>
              <button type="button" className="text-button" disabled={busy} onClick={releaseHold}>Release hold</button>
            </>
          ) : (
            <button type="button" className="button button-primary" disabled={!selectedSeats.length || busy || !token} onClick={holdSeats}>
              {busy ? "Holding seats..." : "Continue to checkout"}
            </button>
          )}
          <Link className="text-button" to="/my-cinema-bookings">My application bookings</Link>
        </aside>
      </div>
    </main>
  );
}

function DirectoryTicket({ booking, onCancel }) {
  const [qr, setQr] = useState("");
  const [pdfError, setPdfError] = useState("");
  useEffect(() => {
    let active = true;
    QRCode.toDataURL(booking.bookingNumber, { margin: 1, width: 160 })
      .then((url) => { if (active) setQr(url); })
      .catch((error) => { if (active) setPdfError(error.message); });
    return () => { active = false; };
  }, [booking.bookingNumber]);
  return (
    <article className={`directory-ticket ${booking.bookingStatus}`}>
      <div className="directory-ticket-main">
        <span className={`theatre-status-badge ${booking.bookingStatus === "confirmed" ? "is-verified" : ""}`}>
          {booking.bookingStatus === "confirmed" ? "Application confirmed" : "Cancelled"}
        </span>
        <h2>{booking.movie.title}</h2>
        <p>{booking.venue.name} · {booking.venue.addressLine}, {booking.venue.area}, {booking.venue.city} {booking.venue.postalCode}</p>
        <p>{formatBookingDate(booking.scheduleDate)} · {booking.timeOfDay} IST · {booking.language} · {booking.format}</p>
        <p>Seats: {booking.seats.map((seat) => `${seat.code} (${seat.category})`).join(", ")}</p>
        <strong>Estimated total: ₹{booking.totalAmount.toFixed(2)}</strong>
        <span className="booking-reference">REFERENCE · {booking.bookingNumber}</span>
      </div>
      <div className="directory-ticket-side">
        {qr && <img src={qr} alt={`QR code for ${booking.bookingNumber}`} />}
        {pdfError && <p className="theatre-service-error">{pdfError}</p>}
        <button type="button" className="button button-subtle" onClick={() =>
          downloadTicket(booking).catch((error) => setPdfError(error.message))}>
          Download PDF ticket
        </button>
        {booking.bookingStatus === "confirmed" && onCancel && (
          <button type="button" className="text-button cancel-action" onClick={() => onCancel(booking.bookingNumber)}>
            Cancel booking
          </button>
        )}
        <small>Application reference only; not valid for cinema entry.</small>
      </div>
    </article>
  );
}

export function CinemaDirectoryConfirmationPage({ token, isGuest, onRequireLogin }) {
  const { bookingNumber } = useParams();
  const location = useLocation();
  const [booking, setBooking] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let active = true;
    if (!token) {
      setLoading(false);
      return () => { active = false; };
    }
    fetchDirectoryBooking(bookingNumber, token)
      .then((value) => { if (active) setBooking(value); })
      .catch((loadError) => { if (active) setError(loadError.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [bookingNumber, token]);
  if (isGuest || !token) {
    return (
      <main className="theatre-page">
        <h1>Sign in to view this booking</h1>
        <button type="button" className="button button-primary" onClick={() =>
          onRequireLogin?.(`${location.pathname}${location.search}`)}>Sign in</button>
      </main>
    );
  }
  if (loading) return <main className="theatre-page"><p className="theatre-state">Loading confirmation...</p></main>;
  if (error || !booking) return <main className="theatre-page"><p className="theatre-state is-error" role="alert">{error || "Booking not found."}</p></main>;
  return (
    <main className="theatre-page directory-confirmation-page">
      <BookingProgress active={3} />
      <header className="theatre-page-heading">
        <span className="section-kicker">BOOKING REFERENCE CREATED</span>
        <h1>Your cinema <em>plan.</em></h1>
        <p>This application booking is confirmed in your account. No cinema payment or external reservation was made.</p>
      </header>
      <BookingNotice />
      <DirectoryTicket booking={booking} onCancel={null} />
      <Link className="button button-primary" to="/my-cinema-bookings">View my bookings</Link>
    </main>
  );
}

export function CinemaDirectoryBookingsPage({ token }) {
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  async function load() {
    setLoading(true);
    try {
      setBookings(await fetchDirectoryBookings(token));
      setError("");
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => { load(); }, [token]);
  async function cancel(bookingNumber) {
    if (!window.confirm("Cancel this application booking? No external cinema reservation or payment is affected.")) return;
    try {
      await cancelDirectoryBooking(bookingNumber, token);
      setNotice("Application booking cancelled.");
      await load();
    } catch (cancelError) {
      setError(cancelError.message);
    }
  }
  return (
    <main className="theatre-page directory-confirmation-page">
      <header className="theatre-page-heading">
        <span className="section-kicker">YOUR TESSERACT ACCOUNT</span>
        <h1>My cinema <em>bookings.</em></h1>
        <p>Application reservations and estimated totals. These are not cinema-issued tickets.</p>
      </header>
      {notice && <p className="inline-notice" role="status">{notice}</p>}
      {error && <p className="theatre-service-error" role="alert">{error}</p>}
      {loading ? <p className="theatre-state">Loading bookings...</p> : bookings.length
        ? <div className="directory-ticket-list">{bookings.map((booking) => (
          <DirectoryTicket key={booking.bookingNumber} booking={booking} onCancel={cancel} />
        ))}</div>
        : <div className="theatre-state">No application bookings yet. <Link to="/cinema-directory">Browse Jaipur cinemas</Link></div>}
    </main>
  );
}
