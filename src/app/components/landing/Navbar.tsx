import { Navbar as CmnNavbar } from "@chauffagistes/cmn/ui";

export default function Navbar() {
    return (
        <CmnNavbar
            logoSrc="/heatboard-icon.png"
            logoAlt="Heatboard"
            links={[
                { label: "Site", href: "https://chauffagistes-btc.fr", external: true },
            ]}
        />
    );
}
