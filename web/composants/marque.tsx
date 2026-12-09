// Le logo blanc va sur fond vert, le logo couleur sur fond clair
export function Marque({ clair }: { clair?: boolean }) {
  return <img className="marque" src={`/fleetiq-logo-horizontal-${clair ? 'blanc' : 'couleur'}.svg`} alt="Fleetiq Africa" width={253} height={88} />;
}
