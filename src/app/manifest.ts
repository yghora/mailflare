import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
	return {
		name: "OverMail",
		short_name: "OverMail",
		description: "E-mail corporativo OverMail.",
		id: "/",
		scope: "/",
		start_url: "/",
		display: "standalone",
		background_color: "#ffffff",
		theme_color: "#e51923",
		icons: [
			{ src: "/icon-192.png", sizes: "192x192", type: "image/png" },
			{ src: "/icon-512.png", sizes: "512x512", type: "image/png" },
			{ src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
		],
	};
}
