export const metadata = { title: "Politique de confidentialité" };

export default function Privacy() {
  return (
    <main className="mx-auto max-w-2xl px-5 py-12 text-soft">
      <h1 className="display mb-2 text-3xl text-cream">Politique de confidentialité</h1>
      <p className="mb-8 text-sm text-muted">QG « De l&apos;Ombre à la Lumière » — dernière mise à jour : 29 novembre 2026</p>
      <h2 className="mt-6 text-lg font-semibold text-cream">Qui sommes-nous</h2>
      <p>« De l&apos;Ombre à la Lumière » est un média de podcast vidéo d&apos;interviews. Ce site est l&apos;outil interne (le « QG ») de l&apos;équipe éditoriale. Il n&apos;est pas ouvert au public : seuls les membres de l&apos;équipe disposent d&apos;un compte.</p>
      <h2 className="mt-6 text-lg font-semibold text-cream">Données traitées</h2>
      <p>Lorsqu&apos;un membre de l&apos;équipe connecte le compte du média à une plateforme (YouTube, Google Drive, Instagram, TikTok), le QG lit uniquement les statistiques publiques et d&apos;audience de ce compte (abonnés, vues, mentions « j&apos;aime », commentaires, partages, liste des publications) afin de les afficher à l&apos;équipe. Aucune donnée de spectateurs ou d&apos;abonnés n&apos;est collectée à titre individuel.</p>
      <h2 className="mt-6 text-lg font-semibold text-cream">Conservation et sécurité</h2>
      <p>Les jetons d&apos;autorisation fournis par les plateformes sont chiffrés avant d&apos;être enregistrés et ne sont jamais affichés. Les statistiques sont conservées pour suivre leur évolution dans le temps. Les données ne sont ni vendues ni partagées avec des tiers.</p>
      <h2 className="mt-6 text-lg font-semibold text-cream">Vos droits</h2>
      <p>Le propriétaire du compte peut à tout moment déconnecter une plateforme depuis Paramètres → Intégrations, ce qui supprime les jetons conservés, et révoquer l&apos;accès depuis les paramètres de sécurité de la plateforme concernée. Pour toute demande (accès, rectification, suppression) : delombrelumiere@gmail.com.</p>
    </main>
  );
}
