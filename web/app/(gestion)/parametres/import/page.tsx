import { Entete } from '@/composants/affichage';
import { ImportExcel } from '@/composants/import-excel';

export const metadata = { title: 'Importer depuis Excel' };

export default function PageImport() {
  return (
    <>
      <Entete titre="Importer depuis Excel" retour={['/parametres', 'Paramètres']}
        texte="Pour entrer d’un coup les motos déjà en circulation, avec leurs investisseurs, leurs conducteurs et ce qui a déjà été payé." />
      <ImportExcel />
    </>
  );
}
