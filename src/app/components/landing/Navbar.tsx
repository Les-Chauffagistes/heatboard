import { Navbar as CmnNavbar } from "@chauffagistes/cmn/ui";

export default function Navbar() {
    return (
        <CmnNavbar
            logoSrc="/heatboard-icon-round.png"
            logoAlt="Heatboard"
            links={[
                { label: "Site", href: "https://chauffagistes-btc.fr", external: true },
                { label: "Créer ma pool", href: "https://chauffagistes-btc.fr/pool/modes", external: true },
            ]}
        />
    );
}
