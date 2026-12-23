import type { Metadata } from "next";
import { PageHeader } from "@/components/layout/dashboard-shell";
import { Card, CardContent } from "@/components/ui/card";
import { LocationForm } from "@/components/provider/location-form";
import { requirePageUser } from "@/modules/auth/session";
import { getProviderProfileForUser } from "@/modules/provider/service";
import { redirect } from "next/navigation";

export const metadata: Metadata = { title: "Add location" };

export default async function NewLocationPage() {
  const user = await requirePageUser(["provider"]);
  if (!(await getProviderProfileForUser(user.id))) redirect("/provider/onboarding");
  return (
    <>
      <PageHeader title="Add a storage location" />
      <Card>
        <CardContent className="pt-5">
          <LocationForm />
        </CardContent>
      </Card>
    </>
  );
}
