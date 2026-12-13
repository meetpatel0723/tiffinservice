"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Loader2 } from "lucide-react";
import { AuthShell } from "@/components/provider/auth-shell";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { useToast } from "@/lib/store";

export default function ProviderRegisterPage() {
  const router = useRouter();
  const { toast } = useToast();
  const [form, setForm] = useState({
    ownerName: "", businessName: "", email: "", phone: "",
    password: "", confirm: "", businessType: "home_kitchen",
    address: "", city: "Ahmedabad", pincode: "", agree: false,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);

  const set = (k: string, v: string | boolean) => {
    setForm((f) => ({ ...f, [k]: v }));
    setErrors((e) => ({ ...e, [k]: "" }));
  };

  const validate = () => {
    const e: Record<string, string> = {};
    if (!form.ownerName.trim()) e.ownerName = "Owner name is required";
    if (!form.businessName.trim()) e.businessName = "Business name is required";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) e.email = "Enter a valid email";
    if (!/^[6-9]\d{9}$/.test(form.phone)) e.phone = "Enter a valid 10-digit mobile number";
    if (form.password.length < 8) e.password = "Password must be at least 8 characters";
    if (form.password !== form.confirm) e.confirm = "Passwords do not match";
    if (!form.address.trim()) e.address = "Business address is required";
    if (!form.agree) e.agree = "You must accept the terms";
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!validate()) return;
    setLoading(true);
    try {
      const res = await fetch("/api/auth/provider/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, confirmPassword: form.confirm }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const message = data.error || "Registration failed. Please try again.";
        toast(message, "error");
        return;
      }
      toast("Account created! Let's set up your business.");
      router.push("/provider/onboarding");
    } catch {
      toast("Registration failed. Please try again.", "error");
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell
      title="Register your tiffin business"
      subtitle="Join TiffinWala and reach thousands of hungry customers"
      footer={
        <>
          Already registered?{" "}
          <Link href="/provider/login" className="font-semibold text-brand-600 hover:underline">Log in</Link>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4" noValidate>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="ownerName">Owner name</Label>
            <Input id="ownerName" value={form.ownerName} onChange={(e) => set("ownerName", e.target.value)} placeholder="Aarti Patel" />
            {errors.ownerName && <p className="mt-1 text-xs text-red-600">{errors.ownerName}</p>}
          </div>
          <div>
            <Label htmlFor="businessName">Business name</Label>
            <Input id="businessName" value={form.businessName} onChange={(e) => set("businessName", e.target.value)} placeholder="Aarti's Kitchen" />
            {errors.businessName && <p className="mt-1 text-xs text-red-600">{errors.businessName}</p>}
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="email">Email address</Label>
            <Input id="email" type="email" value={form.email} onChange={(e) => set("email", e.target.value)} placeholder="you@example.com" />
            {errors.email && <p className="mt-1 text-xs text-red-600">{errors.email}</p>}
          </div>
          <div>
            <Label htmlFor="phone">Mobile number</Label>
            <Input id="phone" value={form.phone} onChange={(e) => set("phone", e.target.value.replace(/\D/g, "").slice(0, 10))} placeholder="9876543210" inputMode="numeric" />
            {errors.phone && <p className="mt-1 text-xs text-red-600">{errors.phone}</p>}
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="password">Password</Label>
            <Input id="password" type="password" value={form.password} onChange={(e) => set("password", e.target.value)} placeholder="Min. 8 characters" />
            {errors.password && <p className="mt-1 text-xs text-red-600">{errors.password}</p>}
          </div>
          <div>
            <Label htmlFor="confirm">Confirm password</Label>
            <Input id="confirm" type="password" value={form.confirm} onChange={(e) => set("confirm", e.target.value)} placeholder="Repeat password" />
            {errors.confirm && <p className="mt-1 text-xs text-red-600">{errors.confirm}</p>}
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="businessType">Business type</Label>
            <Select id="businessType" value={form.businessType} onChange={(e) => set("businessType", e.target.value)}>
              <option value="home_kitchen">Home Kitchen</option>
              <option value="cloud_kitchen">Cloud Kitchen</option>
              <option value="restaurant">Restaurant</option>
              <option value="caterer">Caterer</option>
            </Select>
          </div>
          <div>
            <Label htmlFor="pincode">Service pincode</Label>
            <Input id="pincode" value={form.pincode} onChange={(e) => set("pincode", e.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="380015" inputMode="numeric" />
          </div>
        </div>
        <div>
          <Label htmlFor="address">Business address</Label>
          <Input id="address" value={form.address} onChange={(e) => set("address", e.target.value)} placeholder="Flat, street, landmark" />
          {errors.address && <p className="mt-1 text-xs text-red-600">{errors.address}</p>}
        </div>
        <label className="flex cursor-pointer items-start gap-2.5 text-sm text-zinc-600">
          <input
            type="checkbox"
            checked={form.agree}
            onChange={(e) => set("agree", e.target.checked)}
            className="mt-0.5 h-4 w-4 accent-brand-500"
          />
          <span>
            I agree to the{" "}
            <Link href="/" className="font-medium text-brand-600 hover:underline">Terms & Conditions</Link>{" "}
            and{" "}
            <Link href="/" className="font-medium text-brand-600 hover:underline">Provider Agreement</Link>
          </span>
        </label>
        {errors.agree && <p className="-mt-2 text-xs text-red-600">{errors.agree}</p>}
        <Button type="submit" size="lg" className="w-full" disabled={loading}>
          {loading && <Loader2 className="h-4 w-4 animate-spin" />}
          Create account
        </Button>
      </form>
    </AuthShell>
  );
}
