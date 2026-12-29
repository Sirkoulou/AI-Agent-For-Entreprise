// French copy source: design/html/*.html & docs/10-copy-deck.md.
// The English dictionary is an explicit locale variant of that source copy.
import { EN_TEXTS } from "./texts.en";

const FRENCH_TEXTS = {
  app: {
    name: "AI-Entreprise",
    companyName: "AI-Entreprise",
    headerTitle: "AI-Entreprise",
  },
  common: {
    cancel: "Annuler",
    confirm: "Confirmer",
    delete: "Supprimer",
    save: "Enregistrer",
    close: "Fermer",
    view: "Voir",
    viewEvent: "Voir l'événement",
    viewInscriptions: "Voir les demandes",
    viewReactivation: "Voir la demande",
    viewFAQ: "Voir le tableau",
    viewKnowledge: "Voir la base de connaissance",
    viewProfile: "Voir mon profil",
    notificationUnread: "Non lue",
    notificationRead: "Lue",
    modify: "Modifier",
    remove: "Retirer",
    add: "Ajouter",
    create: "Créer",
    approve: "Approuver",
    reject: "Refuser",
    reactivate: "Réactiver",
    restore: "Restaurer",
    export: "Exporter",
    markAllRead: "Tout marquer comme lu",
    openMenu: "Ouvrir le menu",
    loading: "Chargement...",
    actions: "Actions",
    yes: "Oui",
    no: "Non",
    notifications: "Notifications",
    private: "Privé",
    language: "Langue",
    switchToEnglish: "English",
    switchToFrench: "Français",
    downloadSourceTitle: (name: string) => `Télécharger ${name}`,
  },
  sidebar: {
    ariaLabel: "Navigation principale",
    newChat: "Nouvelle conversation",
    search: "Rechercher",
    analyzeFile: "Analyser un fichier",
    agenda: "Agenda",
    recent: "Récentes",
    emptyRecentList: "Aucune conversation trouvée",
    showMore: "Afficher plus",
    showLess: "Afficher moins",
    defaultUser: {
      name: "Awa Mbarga",
      role: "Stagiaire",
      initials: "AM",
    },
    admin: {
      kb: "Base de connaissance",
      users: "Utilisateurs",
      roles: "Rôles",
      inscriptions: "Demandes d'inscription",
      reactivations: "Réactivations",
      validity: "Validité des comptes",
      aiParams: "Paramètres IA",
      faq: "Questions fréquentes",
    },
  },
  profile: {
    title: "Mon profil",
    roleLabel: "Rôle",
    accessValidUntil: "Accès valable jusqu'au",
    passwordLabel: "Mot de passe",
    passwordLastChanged: "Modifié il y a 3 mois",
    changePassword: "Changer le mot de passe",
    oldPasswordLabel: "Ancien mot de passe",
    newPasswordLabel: "Nouveau mot de passe",
    confirmPasswordLabel: "Confirmer le nouveau mot de passe",
    oldPasswordRequired: "Saisissez votre ancien mot de passe.",
    newPasswordRequired: "Saisissez votre nouveau mot de passe.",
    confirmPasswordRequired: "Confirmez votre nouveau mot de passe.",
    passwordTooShort: "Le mot de passe doit contenir au moins 8 caractères.",
    passwordNumberRequired: "Le mot de passe doit contenir au moins un chiffre.",
    passwordsDoNotMatch: "Les mots de passe ne correspondent pas.",
    incorrectOldPassword: "Votre ancien mot de passe est incorrect.",
    openMenuAriaLabel: "Ouvrir le menu du profil",
    showPasswordAriaLabel: "Afficher le mot de passe",
    hidePasswordAriaLabel: "Masquer le mot de passe",
  },
  auth: {
    loginTitle: "Connexion",
    loginDescription: "Accédez à l'assistant interne d'AI-Entreprise.",
    emailLabel: "Adresse e-mail",
    emailPlaceholder: "nom@entreprise.com",
    passwordLabel: "Mot de passe",
    passwordPlaceholder: "Mot de passe",
    loginButton: "Se connecter",
    forgotPassword: "Mot de passe oublié",
    registerTitle: "Créer un compte",
    registerDescription: "Votre compte sera activé après validation par un administrateur.",
    fullNameLabel: "Nom complet",
    fullNamePlaceholder: "Prénom Nom",
    registerButton: "Envoyer la demande",
    confirmPasswordLabel: "Confirmer le mot de passe",
    confirmPasswordPlaceholder: "Confirmer le mot de passe",
    alreadyHaveAccount: "J'ai déjà un compte",
    createAccount: "Créer un compte",
    deactivatedTitle: "Votre compte a été désactivé",
    deactivatedDescription:
      "La durée de validité des comptes stagiaires est écoulée. Si votre stage n'est pas terminé, vous pouvez demander la réactivation de votre compte pendant 48 heures.",
    remainingTimePrefix: "Temps restant : ",
    defaultRemainingTime: "31 h 20 min",
    adminMessageLabel: "Message à l'administrateur (facultatif)",
    adminMessagePlaceholder: "Ex. Mon stage se termine en mars",
    requestReactivationButton: "Demander la réactivation",
    logoutButton: "Se déconnecter",
    logoutConfirmationTitle: "Se déconnecter ?",
    logoutConfirmationDescription: "Vos conversations sont conservées.",
    requestSentTitle: "Demande envoyée",
    requestSentDescription:
      "Un administrateur va examiner votre demande de réactivation. Vous serez informé par e-mail de sa décision.",
    backToLoginButton: "Retour à la connexion",
    delayExceededTitle: "Délai de réactivation dépassé",
    delayExceededDescription:
      "Le délai de 48 heures est écoulé et la réactivation n'est plus possible depuis cette page. Contactez un administrateur d'AI-Entreprise.",
    deletedTitle: "Compte supprimé",
    deletedDescriptionFallback:
      "Votre compte a été supprimé. Il peut être récupéré pendant 30 jours : contactez un administrateur pour le restaurer.",
    deletedRecoverablePrefix: "Récupérable jusqu'au ",
    pendingTitle: "Compte en attente de validation",
    pendingDescriptionFallback:
      "Votre demande d'inscription a bien été reçue. Un administrateur doit l'approuver avant votre première connexion. Vous serez informé par e-mail.",
    refusedTitle: "Demande d'inscription refusée",
    refusedDescription:
      "Votre demande n'a pas été acceptée. Si vous pensez qu'il s'agit d'une erreur, contactez un administrateur d'AI-Entreprise.",
    passwordResetSuccess: "Votre mot de passe a été modifié. Vous pouvez vous connecter.",
    passwordResetTitle: "Récupérer l'accès",
    passwordResetDescription:
      "Saisissez l'un de vos codes de récupération personnels, puis choisissez un nouveau mot de passe.",
    recoveryCodeLabel: "Code de récupération",
    recoveryCodePlaceholder: "Votre code personnel",
    passwordResetInvalid:
      "Le mot de passe doit contenir au moins 8 caractères et un chiffre.",
    passwordResetFailed: "La réinitialisation a échoué.",
    saveNewPassword: "Enregistrer le nouveau mot de passe",
    lostCodesDescription:
      "Vous avez perdu tous vos codes ? Contactez un administrateur pour supprimer ce compte, puis créez une nouvelle demande avec les mêmes informations.",
    dataRetainedUntil: (date: string) => `Données conservées jusqu'au ${date}`,
    pendingDescriptionWithDate: (date: string) =>
      `Votre demande d'inscription du ${date} a bien été reçue. Un administrateur doit l'approuver avant votre première connexion. Vous serez informé par e-mail.`,
    deletedDescriptionWithDates: (deleted: string, purge: string) =>
      `Votre compte a été supprimé le ${deleted}. Il peut être récupéré jusqu'au ${purge} : contactez un administrateur pour le restaurer.`,
    deletedDescriptionWithPurgeDate: (purge: string) =>
      `Votre compte a été supprimé. Il peut être récupéré jusqu'au ${purge} : contactez un administrateur pour le restaurer.`,
  },
  chat: {
    welcomeTitle: "Comment puis-je vous aider ?",
    faqTitle: "Questions fréquentes",
    inputPlaceholder: "Posez une question sur AI-Entreprise",
    inputAriaLabel: "Votre question",
    addFileAriaLabel: "Ajouter un fichier",
    conversationUnavailable: "Cette conversation ne peut pas être ouverte.",
    extractKeyPointsPrompt: "Extrais les points clés.",
    analyzeDocumentReportPrompt: "Analyse ce document et rédige un rapport.",
    summarizeDocumentPrompt: "Résume ce document.",
    summarizeAction: "Résumer",
    keyPointsAction: "Points clés",
    streamUnavailableError: "Le flux de réponse est indisponible.",
    streamInvalidError: "Le flux de réponse est invalide.",
    streamInterruptedError: "La réponse a été interrompue. Réessayez.",
    unsupportedFileType:
      "Format non pris en charge. Choisissez un fichier PDF, DOCX, TXT, XLS, XLSX ou CSV.",
    emptyFile: "Le fichier est vide.",
    fileTooLarge: (size: number) =>
      `Le fichier dépasse la taille maximale de ${size} Mo.`,
    sendAriaLabel: "Envoyer",
    stopGeneration: "Arrêter la génération",
    structuredGeneration: "Génération du rendu en cours…",
    inputDisabled: "Saisie désactivée",
    newDiscussion: "Nouvelle discussion",
    contextLimitBanner:
      "Cette discussion a atteint la limite de contexte. Commencez une nouvelle discussion pour continuer.",
    expirationWarning:
      "Votre accès stagiaire expire dans 7 jours. Si votre stage se prolonge, contactez un administrateur.",
    delayExceeded:
      "Le délai de 48 heures est dépassé. Contactez un administrateur.",
    disclaimer:
      "Les réponses proviennent uniquement des documents internes accessibles à votre rôle.",
    chartGeneratedAriaLabel: "Graphique généré par l'assistant",
    chartLegendAriaLabel: "Légende du graphique",
    chartCategoriesAriaLabel: (categories: string) =>
      `Graphique avec les catégories ${categories}.`,
    deleteConversationTitle: "Supprimer la conversation",
    deleteConversationAriaLabel: (title: string) =>
      `Supprimer la conversation ${title}`,
    deleteConversationConfirmTitle: "Supprimer la conversation ?",
    deleteConversationConfirmDescription: (title: string) =>
      `La conversation « ${title} » et ses messages seront supprimés définitivement.`,
    diagramGeneratedAriaLabel: "Schéma généré par l'assistant",
    diagramCaption: "Schéma généré à partir de la réponse de l'assistant.",
    classDiagramGeneratedAriaLabel: "Diagramme de classes généré par l'assistant",
    sequenceDiagramGeneratedAriaLabel: "Diagramme de séquence généré par l'assistant",
    tableAnswerAriaLabel: "Tableau de la réponse",
    seriesLabel: "Série",
    faq: [
      "Quelle est l'histoire de cette entreprise ?",
      "Quels sont ses différents départements ?",
      "Quels services propose-t-elle ?",
      "Comment fonctionne son département informatique ?",
      "Quelles sont les procédures à respecter ?",
      "Quels outils sont utilisés par les collaborateurs ?",
    ],
  },
  modals: {
    approveAccount: {
      title: "Approuver ce compte ?",
      description: "Fatou Ndiaye pourra se connecter, sans rôle spécifique.",
      confirm: "Approuver",
    },
    deleteAccount: {
      title: "Supprimer ce compte ?",
      description:
        "Le compte sera désactivé immédiatement et récupérable pendant 30 jours avant la purge définitive.",
      confirm: "Supprimer",
    },
    removeDocument: {
      title: "Retirer ce document ?",
      description:
        "Il sera retiré de la base vectorielle et ne sera plus cité dans les réponses.",
      confirm: "Retirer",
    },
    deleteRole: {
      title: "Supprimer ce rôle ?",
      description: "Les 4 membres perdront l'accès aux documents liés à ce rôle.",
      confirm: "Supprimer",
    },
    removeMember: {
      title: "Retirer ce membre ?",
      description: "Samuel Eto n'aura plus les droits de ce rôle.",
      confirm: "Retirer",
    },
    exportReport: {
      title: "Exporter le rapport",
      description: "Choisissez le format du fichier.",
      legend: "Format du fichier",
      pdf: "PDF",
      excel: "Excel",
      confirm: "Exporter",
    },
    createFolder: {
      title: "Créer un dossier",
      description:
        "Donnez un nom au dossier, vous pourrez y ajouter des documents ensuite.",
      label: "Nom du dossier",
      placeholder: "Ex. Procédures",
      confirm: "Créer",
    },
    addDocument: {
      title: "Ajouter un document",
      label: "Titre du document",
      placeholder: "Titre du document",
      confirm: "Ajouter",
    },
    deleteFolder: {
      title: "Supprimer ce dossier ?",
      description:
        "Le dossier et ses 3 documents seront retirés de la base de connaissance.",
      confirm: "Supprimer",
    },
    reactivateAccount: {
      title: "Réactiver ce compte ?",
      description:
        "Lea Mvondo retrouve l'accès pour une nouvelle durée de validité.",
      confirm: "Réactiver",
    },
    rejectRequest: {
      title: "Refuser la demande ?",
      description:
        "La personne sera informée par e-mail. Son compte reste désactivé.",
      confirm: "Refuser",
    },
    saveValidityDuration: {
      title: "Enregistrer la nouvelle durée ?",
      description: "Elle s'applique à tous les comptes stagiaires actifs.",
      confirm: "Enregistrer",
    },
  },
  toasts: {
    invalidCredentials:
      "Identifiants incorrects. Vérifiez votre e-mail et votre mot de passe.",
    requestSent: "Demande envoyée. Un administrateur validera votre compte.",
    infoNotFound:
      "Je n'ai pas trouvé cette information dans les documents auxquels vous avez accès.",
    unsupportedFormat:
      "Ce format n'est pas pris en charge. Importez un PDF, DOCX ou TXT.",
    sessionExpired: "Votre session a expiré. Reconnectez-vous pour continuer.",
    modelParamsSaved: "Paramètres du modèle enregistrés.",
    reportExportedPdf: "Rapport exporté en PDF.",
    exportFailed: "L'export a échoué. Réessayez dans un instant.",
    participantAdded: "Participant ajouté. Il en sera notifié.",
    eventAddedNotification:
      "Awa Mbarga vous a ajouté à l'événement Point d'intégration, lundi 23 novembre à 09:00.",
    inactiveAccount: "Cette personne n'a pas de compte actif.",
    accessExpires7Days:
      "Votre accès stagiaire expire dans 7 jours. Si votre stage se prolonge, contactez un administrateur.",
    reactivationAccepted:
      "Votre demande de réactivation a été acceptée. Vous pouvez vous connecter.",
    reactivationRefused:
      "Votre demande de réactivation a été refusée. Contactez un administrateur.",
    delay48hExceeded:
      "Le délai de 48 heures est dépassé. Contactez un administrateur.",
    reactivationSent: "Demande de réactivation envoyée.",
    validityDurationSaved: "Durée de validité enregistrée.",
    reportCopiedClipboard: "Rapport copié dans le presse-papiers.",
    reportExportedExcel: "Rapport exporté en Excel.",
    passwordChanged: "Mot de passe modifié.",
    operationFailed: "Une erreur est survenue.",
    accountApproved: (name: string) => `Compte ${name} approuvé.`,
    accountDeleted: (name: string) => `Compte ${name} supprimé.`,
    accountReactivated: (name: string) => `Compte ${name} réactivé.`,
    accountRestored: (name: string) => `Compte ${name} restauré.`,
    conversationDeleted: "Conversation supprimée.",
    registrationRejected: (name: string) => `Demande de ${name} refusée.`,
    reactivationRejected: (name: string) => `Demande de ${name} refusée.`,
    roleAssigned: (name: string, role: string) =>
      `Rôle de ${name} mis à jour : ${role}.`,
    roleCreated: "Rôle créé.",
    roleUpdated: "Rôle mis à jour.",
    roleDeleted: "Rôle supprimé.",
    folderCreated: "Dossier créé.",
    folderDeleted: "Dossier supprimé.",
    documentRemoved: "Document retiré.",
    documentAdded: "Document ajouté.",
    faqSaved: "Questions enregistrées.",
    eventSaved: "Enregistrer ✓",
    eventCreationFailed: "Erreur lors de la création.",
    eventCreated: "Événement créé avec succès.",
    eventSaveFailed: "Erreur lors de l'enregistrement.",
    eventDeleteFailed: "Erreur lors de la suppression.",
    participantRemovalFailed: "Erreur lors du retrait.",
    reminderSaveFailed: "Erreur.",
  },
  notifications: {
    staleTarget:
      "Cette notification n'est plus valide. Le contenu demandé n'existe plus.",
  },
  agenda: {
    title: "Agenda",
    thisWeek: "Cette semaine",
    reminderH1: "Rappel H-1",
    manage: "Gérer",
    reminderTitle: "Rappel : Point d'intégration",
    reminderTime: "Commence dans 1 heure.",
    reminderDetail:
      "Commence dans 1 heure, lundi 23 novembre à 09:00. Rappel global.",
    personalReminderTitle: "Rappel personnel : Revue de projet",
    personalReminderDetail: "Demain à 09:00, rappel que vous avez ajouté.",
    eventAddedTitle: "Ajout à un événement",
    eventAddedDetail: "Awa Mbarga vous a ajouté à Point d'intégration.",
    newEvent: "Nouvel événement",
    titleLabel: "Titre",
    titlePlaceholder: "Titre de l'événement",
    titleRequired: "Le titre est requis.",
    descriptionLabel: "Description",
    descriptionPlaceholder: "Objet et déroulé de l'événement",
    descriptionRequired: "La description est requise.",
    dateLabel: "Date et heure",
    datePlaceholder: "jj/mm/aaaa, hh:mm",
    dateRequired: "La date et l'heure sont requises.",
    datePickerSelectionLabel: "Sélection de la date et de l'heure",
    datePickerPreviousMonth: "Mois précédent",
    datePickerNextMonth: "Mois suivant",
    datePickerToday: "Aujourd'hui",
    datePickerHour: "Heure",
    datePickerHours: "Heures",
    datePickerMinutes: "Minutes",
    datePickerHelp: "Choisissez le jour, puis l'heure de début de l'événement.",
    datePickerDone: "Terminer",
    locationLabel: "Lieu ou lien",
    locationPlaceholder: "Salle ou lien visio",
    participantsLabel: "Participants",
    participantSearchPlaceholder: "Rechercher un collègue",
    participantSearchButton: "Rechercher",
    participantGroupsLabel: "Ajouter les membres d'un rôle",
    participantGroupsNote:
      "Les personnes sélectionnées et les membres approuvés des rôles choisis seront invités et notifiés.",
    selectedParticipantsLabel: "Personnes sélectionnées",
    participantCountSingular: "personne approuvée",
    participantCountPlural: "personnes approuvées",
    participantsRequired:
      "Ajoutez au moins une personne ou sélectionnez un rôle avant de créer l'événement.",
    noParticipantsFound: "Aucun compte approuvé correspondant.",
    participantSearchRequired: "Saisissez un nom ou une adresse e-mail.",
    participantGroupsEmpty: "Aucun rôle avec des comptes approuvés disponibles.",
    createButton: "Créer l'événement",
    autoReminderNote:
      "Un rappel une heure avant est appliqué automatiquement à tous les participants.",
    detailsTitle: "Détails",
    saveButton: "Enregistrer",
    deleteEventButton: "Supprimer l'événement",
    participantsTitle: "Participants",
    participantsNote:
      "Les personnes ajoutées sont notifiées et ne peuvent pas refuser. Seul l'organisateur peut les retirer.",
    addParticipantPlaceholder: "Rechercher un collègue",
    addParticipantAriaLabel: "Rechercher un collègue",
    addParticipantButton: "Ajouter",
    removeButton: "Retirer",
    remindersTitle: "Rappels",
    globalReminderLabel: "Une heure avant",
    globalReminderBadge: "Global, non modifiable",
    personalRemindersLabel: "Mes rappels personnels",
    deleteReminderButton: "Supprimer",
    addReminderButton: "Ajouter un rappel",
    addedBannerPrefix: "vous a ajouté à cet événement.",
    organizerLabel: "Organisatrice",
    participantLabel: "Participant",
    dateFieldLabel: "Date",
    locationFieldLabel: "Lieu ou lien",
    organizerFieldLabel: "Organisatrice",
    backAriaLabel: "Retour",
    deleteConfirmTitle: "Supprimer cet événement ?",
    deleteConfirmDescription:
      "L'événement sera supprimé pour tous les participants.",
    addReminderPlaceholder: "Ex. La veille à 09:00",
    addReminderLabel: "Libellé du rappel",
    eventNotFound: "Événement introuvable.",
    invalidReminderOffset:
      "Saisissez un délai en heures/minutes avant l'événement ou « La veille à HH:MM ».",
    noEvents: "Aucun événement cette semaine.",
  },
  admin: {
    kbTitle: "Base de connaissance",
    createFolder: "Créer un dossier",
    addDocuments: "Ajouter des documents",
    deleteFolder: "Supprimer le dossier",
    indexed: "Indexé",
    indexingInProgress: "Indexation en cours",
    indexingFailed: "L'indexation du document a échoué.",
    showAllFolders: "Tout afficher",
    hideAllFolders: "Tout masquer",
    emptyFolder: "Aucun dossier dans la base de connaissance.",
    empty: "Vide",
    documentCount: (count: number) => `${count} document${count !== 1 ? "s" : ""}`,
    showFolderContents: "Afficher le contenu",
    hideFolderContents: "Masquer le contenu",
    accessPrefix: "Accès :",
    noFolderRoles: "Aucun rôle",
    manageAccess: "Gérer l'accès",
    uploadInProgress: (name: string) => `Envoi de « ${name} » en cours…`,
    emptyFolderGuidance:
      "Dossier vide. Ajoutez des documents pour qu'il soit utile aux rôles ayant accès.",
    emptyFolderShort: "Dossier vide. Ajoutez des documents.",
    documentTooLarge: (size: number) =>
      `Le document dépasse la taille maximale de ${size} Mo.`,
    accessUpdated: "Accès mis à jour.",
    roleSettingsTitle: "Paramètres du rôle",
    membersAndFoldersCount: (members: number, folders: number) =>
      `${members} membres, ${folders} dossiers accessibles`,
    noRole: "Sans rôle",
    adminRole: "Administrateur",
    internRole: "Stagiaire",
    folderNameLabel: "Nom du dossier",
    searchApprovedAccounts: "Rechercher parmi les comptes approuvés",
    searchAccount: "Rechercher un compte",
    addMember: "Ajouter",
    agendaAccessYes: "Oui",
    agendaAccessNo: "Non",
    editRole: "Modifier",
    deleteRole: "Supprimer",
    allRoleActions: "Actions",
    roleDeleteConfirmTitle: "Supprimer ce rôle ?",
    roleDeleteConfirmDescription: (members: number) =>
      `${members} membres perdront l'accès aux documents liés à ce rôle.`,
    folderAccessDescription:
      "Choisissez les rôles qui peuvent consulter ce dossier. Les rôles sélectionnés partagent la même collection de documents.",
    alwaysAllowedRole: (roleName: string) => `${roleName} (toujours autorisé)`,
    activeUserStatus: "Actif",
    disabledUserStatus: "Désactivé",
    deletedUserStatus: "Supprimé",
    deletedUserStatusWithPurge: (date: string) => `Supprimé, purge le ${date}`,
    userCannotDeleteSelf:
      "Un administrateur ne peut pas supprimer son propre compte. Cette action doit être effectuée par un autre administrateur.",
    faqAudienceDescription:
      "Ces questions s'affichent uniquement aux utilisateurs du niveau de base (stagiaire).",
    questionLabel: (number: number) => `Question ${number}`,
    addQuestion: "Ajouter une question",
    saveQuestion: "Enregistrer",
    validityDescription:
      "À l'échéance, les comptes au rôle Stagiaire sont désactivés automatiquement. Cela inclut les comptes approuvés sans rôle spécifique.",
    globalValidityDuration: "Durée de validité globale",
    durationLabel: "Durée",
    durationUnitLabel: "Unité de durée",
    validityUnits: {
      days: "jours",
      weeks: "semaines",
      months: "mois",
    },
    autoDeactivateAtExpiry: "Désactiver automatiquement les comptes à l'échéance",
    reactivationWindowNote:
      "Après la désactivation, l'utilisateur dispose de 48 heures pour demander une réactivation si son stage n'est pas terminé. Ce délai n'est pas modifiable.",
    recoveryRequestReceived: "Demande reçue",
    noMessage: "Aucun",
    reactivationIntro:
      "Les stagiaires désactivés peuvent demander une réactivation pendant 48 heures.",
    userNameColumn: "Nom",
    emailColumn: "E-mail",
    roleColumn: "Rôle",
    requestDateColumn: "Date de la demande",
    deactivatedDateColumn: "Désactivé le",
    messageColumn: "Message",
    statusColumn: "Statut",
    actionColumn: "Action",
    youSuffix: " (vous)",
    deactivatedOn: (date: string) => `Désactivé le ${date}`,
    requestStatus: "Demande reçue",
    noRequestStatus: (hours: number) => `Pas de demande, ${hours} h restantes`,
    expiredStatus: "Délai dépassé",
    noRequestsMessage: "Aucun",
    accountCannotDeleteSelf:
      "Un administrateur ne peut pas supprimer son propre compte. Cette action doit être effectuée par un autre administrateur.",
    purgeStatus: (date: string) => `Supprimé, purge le ${date}`,
    ollamaModel: "Modèle Ollama",
    temperature: "Température",
    topP: "Top-p",
    repetitionPenalty: "Pénalité de répétition",
    highRepetitionPenalty:
      "Une pénalité élevée (≥ 1.5) peut tronquer ou bloquer les réponses du modèle (recommandé : 1.1).",
    maxResponseLength: "Longueur maximale des réponses",
    ragConfidenceThreshold: "Seuil de confiance RAG",
    highRagThreshold:
      "Attention : un seuil ≥ 0.85 (et surtout 1.0) rejette presque toutes les questions comme hors-corpus sans appeler le modèle (recommandé : 0.5 à 0.6).",
    reset: "Réinitialiser",
    saveModelSettings: "Enregistrer",
    faqDescription:
      "Ces questions s'affichent uniquement aux utilisateurs du niveau de base (stagiaire).",
    addFaqQuestion: "Ajouter une question",
    saveFaq: "Enregistrer",
    knowledgeBaseEmpty: "Aucun dossier dans la base de connaissance.",
    showAll: "Tout afficher",
    hideAll: "Tout masquer",
    showContents: "Afficher le contenu",
    hideContents: "Masquer le contenu",
    accessLabel: "Accès :",
    emptyFolderWithGuidance:
      "Dossier vide. Ajoutez des documents pour qu'il soit utile aux rôles ayant accès.",
    emptyFolderMobile: "Dossier vide. Ajoutez des documents.",
    uploadDocument: "Ajouter",
    modelLoadError: "Chargement…",
    modelName: "Modèle Ollama",
    repetitionPenaltyWarning:
      "Une pénalité élevée (≥ 1.5) peut tronquer ou bloquer les réponses du modèle (recommandé : 1.1).",
    ragThresholdWarning:
      "Attention : un seuil ≥ 0.85 (et surtout 1.0) rejette presque toutes les questions comme hors-corpus sans appeler le modèle (recommandé : 0.5 à 0.6).",
    recoveryCodesTitle: "Vos codes de récupération",
    privateFileBadge: "Privé",
    reactivationRequestSubmitted: "Désactivé, demande envoyée",
    usersTitle: "Utilisateurs",
    searchUser: "Rechercher un utilisateur",
    activeStatus: "Actif",
    activeExpiring: "Actif, expire le 15/02/2027",
    disabledReactivation: "Désactivé, réactivation possible pendant 31 h",
    deletionScheduled: "Suppression le 20/12/2026",
    rolesTitle: "Rôles",
    createRole: "Créer un rôle",
    roleNameLabel: "Nom du rôle",
    roleNamePlaceholder: "Ex. Équipe technique",
    accessibleFoldersLegend: "Dossiers accessibles",
    agendaManagementLabel: "Gestion de l'agenda",
    membersHeading: "Membres",
    searchAccountPlaceholder: "Rechercher un compte",
    searchAccountAriaLabel: "Rechercher parmi les comptes approuvés",
    saveRoleButton: "Enregistrer le rôle",
    inscriptionsTitle: "Demandes d'inscription",
    inscriptionsDescription:
      "Les comptes approuvés n'ont aucun rôle spécifique. Attribuez-les ensuite depuis la page Rôles.",
    noPendingInscriptions: "Aucune demande d'inscription en attente.",
    reactivationsTitle: "Demandes de réactivation",
    validityTitle: "Validité des comptes stagiaires",
    aiParamsTitle: "Paramètres du modèle",
    faqTitle: "Questions fréquentes",
  },
  report: {
    title: "Rapport : organisation d'AI-Entreprise",
    previewTitle: "Aperçu du rapport",
    subtitle: "Brouillon, 2 pages",
    generatedFrom: "Généré à partir du guide d'organisation interne",
    rolesTitle: "1. Pôles et rôles",
    sourcesTitle: "2. Sources",
    modify: "Modifier",
    export: "Exporter",
    preview: "Prévisualiser",
    enlarge: "Agrandir",
    requestModification: "Demander une modification",
    requestModificationPlaceholder: "Demander une modification",
    requestModificationAriaLabel: "Demander une modification du rapport",
    closePreviewAriaLabel: "Fermer l'aperçu",
    copyReportAriaLabel: "Copier le rapport",
    pageInfo: "Page 1 sur 2",
    pagePrefix: "Page ",
    pageOf: " sur ",
    zoomInAriaLabel: "Zoom avant",
    zoomOutAriaLabel: "Zoom arrière",
    sectionAdded:
      "Section ajoutée. Une nouvelle version du rapport est disponible, cliquez sur Prévisualiser pour la consulter.",
    reportReady: "Voici le rapport demandé.",
    previewReportAriaLabel: "Aperçu du rapport",
    closePanelAriaLabel: "Fermer le panneau",
  },
  recovery: {
    codesTitle: "Vos codes de récupération",
    codesDescription:
      "Conservez ces huit codes dans un endroit sûr. Chaque code ne peut être utilisé qu'une seule fois pour choisir un nouveau mot de passe.",
    codesWarning:
      "Cette liste ne sera plus affichée après validation. Si vous perdez tous vos codes, l'administrateur devra supprimer ce compte avant la création d'un nouveau compte.",
    confirmCodesError: "Les codes n'ont pas pu être confirmés. Réessayez.",
    acknowledging: "Enregistrement...",
    acknowledgeCodes: "J'ai enregistré mes codes",
    noCodesAvailable:
      "Aucun code n'est disponible dans cette session. Si vous avez perdu vos codes, contactez un administrateur.",
    continue: "Continuer",
  },
  passwordRecovery: {
    passwordLabel: "Nouveau mot de passe",
    passwordConfirmationLabel: "Confirmer le nouveau mot de passe",
    returnToLogin: "Retour à la connexion",
  },
} as const;

export type FrenchTexts = typeof FRENCH_TEXTS;

export type LocaleShape<T> =
  T extends (...args: infer A) => infer R
    ? (...args: A) => R extends string ? string : LocaleShape<R>
    : T extends string
      ? string
      : T extends readonly (infer U)[]
        ? readonly LocaleShape<U>[]
        : T extends object
          ? { [K in keyof T]: LocaleShape<T[K]> }
          : T;

export type TextLocale = "fr" | "en";

let activeTextLocale: TextLocale = "fr";

export function setTextLocale(locale: TextLocale): void {
  activeTextLocale = locale;
}

function localizedProxy<T extends object>(french: T, english: unknown): T {
  if (typeof english !== "object" || english === null) return french;
  return new Proxy(french, {
    get(target, property, receiver) {
      const frenchValue = Reflect.get(target, property, receiver);
      const englishValue = Reflect.get(english, property);
      if (frenchValue && typeof frenchValue === "object") {
        return localizedProxy(frenchValue, englishValue);
      }
      return activeTextLocale === "en" && englishValue !== undefined
        ? englishValue
        : frenchValue;
    },
  });
}

export const TEXTS: typeof FRENCH_TEXTS = localizedProxy(FRENCH_TEXTS, EN_TEXTS);

export function translateRoleName(roleName: string): string {
  if (roleName === "Administrateur") return TEXTS.admin.adminRole;
  if (roleName === "Stagiaire") return TEXTS.admin.internRole;
  return roleName;
}

export default TEXTS;
