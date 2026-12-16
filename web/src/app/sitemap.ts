import type { MetadataRoute } from "next";
import { searchColleges } from "@/lib/api";

const BASE = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const staticRoutes: MetadataRoute.Sitemap = [
    { url: `${BASE}/`, changeFrequency: "weekly", priority: 1 },
    { url: `${BASE}/colleges`, changeFrequency: "daily", priority: 0.9 },
  ];

  // one entry per approved, publicly visible college
  let collegeRoutes: MetadataRoute.Sitemap = [];
  try {
    const data = await searchColleges({ perPage: 50 });
    if (data) {
      collegeRoutes = data.items.map((c) => ({
        url: `${BASE}/colleges/${c.slug}`,
        lastModified: new Date(),
        changeFrequency: "daily" as const,
        priority: 0.8,
      }));
    }
  } catch {
    // API offline — still emit static routes
  }

  return [...staticRoutes, ...collegeRoutes];
}
