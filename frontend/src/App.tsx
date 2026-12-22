import { Routes, Route, Link } from "react-router-dom";
import { Toaster } from "@/components/ui/sonner";
import Home from "@/pages/Home";
import Book from "@/pages/Book";
import Checkout from "@/pages/Checkout";
import Payment from "@/pages/Payment";
import TicketPage from "@/pages/TicketPage";
import AdminLogin from "@/pages/admin/AdminLogin";
import { AdminLayout } from "@/pages/admin/AdminLayout";
import Dashboard from "@/pages/admin/Dashboard";
import { Bookings, Payments } from "@/pages/admin/BookingsPayments";
import Checkin, { Tickets } from "@/pages/admin/CheckinTickets";
import { Messages, Reports, Walkins } from "@/pages/admin/Ops";
import SettingsPage from "@/pages/admin/Settings";

function NotFound() {
  return (
    <div className="grid min-h-screen place-items-center bg-void text-center">
      <div><h1 className="text-5xl font-bold">Page not found</h1><Link to="/" className="mt-4 inline-block text-saffron" data-testid="notfound-home-link">Back to the festival</Link></div>
    </div>
  );
}

// One <Route> per page in src/pages; BrowserRouter already wraps this in main.tsx.
export default function App() {
  return (
    <>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/book" element={<Book />} />
        <Route path="/checkout" element={<Checkout />} />
        <Route path="/payment/:reference" element={<Payment />} />
        <Route path="/ticket/:token" element={<TicketPage />} />
        <Route path="/admin/login" element={<AdminLogin />} />
        <Route path="/admin" element={<AdminLayout />}>
          <Route index element={<Dashboard />} />
          <Route path="bookings" element={<Bookings />} />
          <Route path="payments" element={<Payments />} />
          <Route path="tickets" element={<Tickets />} />
          <Route path="checkin" element={<Checkin />} />
          <Route path="walkins" element={<Walkins />} />
          <Route path="reports" element={<Reports />} />
          <Route path="messages" element={<Messages />} />
          <Route path="settings" element={<SettingsPage />} />
        </Route>
        <Route path="*" element={<NotFound />} />
      </Routes>
      <Toaster richColors />
    </>
  );
}
