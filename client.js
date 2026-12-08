/**
 * Browser half of the quota auto-resume plugin.
 *
 * The Harness web client has no bundler for user plugins, so this file is a
 * hand-written module factory in the same shape as the shipped client bundles:
 * `React.createElement` instead of JSX, no TypeScript, and no import of any
 * Harness Client package. The Harness UI rules ask every plugin to own its
 * controls instead of importing `@deepseek-ai/dsh-client-ui-primitives`, so the
 * switch, the text field and the form shell below are local copies of the
 * host markup, renamed under the `dsh-quota-` prefix and styled only with
 * `--dsw-alias-*` theme tokens.
 *
 * The plugin owns exactly one row in the Plugins page (`quota-autoresume`), so
 * its configuration page is contributed through the keyed `plugins.row.config`
 * slot with the key `<package name>#<row id>`.
 */

window.__ModuleLoader__.load({
  id: '@local/dsh-quota-autoresume',
  factory: require => {
    var module = { exports: {} }
    var exports = module.exports
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })

    var React = require('react')
    var useState = React.useState
    var useEffect = React.useEffect
    var useRef = React.useRef
    var useMemo = React.useMemo

    /** Settings namespace, identical to the row id in cordis.patch.yml. */
    var NS = 'quota-autoresume'
    /** Row key of the keyed slot, `<package name>#<row id>`. */
    var ROW_KEY = '@local/dsh-quota-autoresume#quota-autoresume'

    var en = {
      title: 'Quota auto-resume',
      description: 'Waits for the plan quota to reset and resumes the interrupted task.',
      enabled: 'Enable auto-resume',
      enabledHint: 'When off, no task is parked and nothing is resumed after a reset.',
      resetSlots: 'Reset slots',
      resetSlotsHint: 'Comma-separated HH:MM clock slots, for example 00:00, 05:00, 10:00. At least one is required.',
      resetSlotsInvalid: 'The reset slots are malformed; use the HH:MM form with a zero-padded hour.',
      resumeMessage: 'Resume prompt',
      resumeMessageHint: 'The prompt written back into the interrupted task once the quota is back.',
      resumeMessageInvalid: 'This prompt cannot be empty.',
      detectAllErrors: 'Treat every error as quota',
      detectAllErrorsHint: 'When on, any failure counts as an exhausted quota, which risks false positives.',
      maxAttempts: 'Maximum resume attempts',
      maxAttemptsHint: '0 means no limit.',
      maxAttemptsInvalid: 'Enter a whole number of 0 or more, or leave the field empty.',
      quotaPatterns: 'Quota patterns',
      quotaPatternsHint: 'Comma-separated regular-expression fragments that recognize an exhausted quota.',
      quotaPatternsInvalid: 'Enter one or more patterns separated by commas, or leave the field empty.',
      overridden: 'Overridden',
      reset: 'Reset to default',
      unavailable: 'This plugin is not loaded, so it cannot be configured right now.',
      readOnly: 'This deployment stores settings read-only.',
      saveFailed: 'The deployment did not accept these values; they were left for you to correct.',
      save: 'Save',
      saving: 'Saving…',
      discard: 'Discard changes',
      fixInvalidFields: 'Correct the highlighted fields before saving.',
      noChanges: 'There are no unsaved changes.',
      summary: 'Reset slots {slots}',
      summaryFallback: 'Waiting for the plan quota to reset.',
    }

    var zh = {
      title: '套餐额度自动续跑',
      description: '额度耗尽导致任务中断时，等待额度重置后自动续跑。',
      enabled: '启用自动续跑',
      enabledHint: '关闭后不再停放任务，也不会在额度重置后自动续跑。',
      resetSlots: '重置时段',
      resetSlotsHint: '用英文逗号分隔的 HH:MM 时间点，例如 00:00, 05:00, 10:00，至少需要一个。',
      resetSlotsInvalid: '重置时段格式不正确，请使用 HH:MM 格式。',
      resumeMessage: '续跑提示词',
      resumeMessageHint: '额度恢复后写入原任务的续跑提示。',
      resumeMessageInvalid: '续跑提示词不能为空。',
      detectAllErrors: '识别所有错误',
      detectAllErrorsHint: '开启后任何错误都会被视为额度耗尽，存在误判风险。',
      maxAttempts: '最大续跑次数',
      maxAttemptsHint: '0 表示不限制。',
      maxAttemptsInvalid: '请输入 0 或更大的整数，或留空。',
      quotaPatterns: '额度特征',
      quotaPatternsHint: '用英文逗号分隔的正则片段，用于识别额度耗尽的报错。',
      quotaPatternsInvalid: '请输入用逗号分隔的一个或多个特征，或留空。',
      overridden: '已覆盖',
      reset: '恢复默认',
      unavailable: '该插件当前未加载，暂时无法配置。',
      readOnly: '本部署的设置为只读。',
      saveFailed: '本部署没有接受这些值，已保留供你修改。',
      save: '保存',
      saving: '保存中…',
      discard: '放弃修改',
      fixInvalidFields: '请先修正标记出的字段再保存。',
      noChanges: '当前没有未保存的修改。',
      summary: '重置时段 {slots}',
      summaryFallback: '等待套餐额度重置。',
    }

    var ja = {
      title: 'クォータ自動再開',
      description: 'クォータ切れで中断したタスクを待ち、クォータ復旧後に再開します。',
      enabled: '自動再開を有効にする',
      enabledHint: '無効の場合、タスクを保留せず再開もしません。',
      resetSlots: 'リセット時刻',
      resetSlotsHint: 'HH:MM 形式をカンマ区切りで指定します。少なくとも 1 つ必要です。',
      resetSlotsInvalid: '形式が不正です。HH:MM を使ってください。',
      resumeMessage: '再開プロンプト',
      resumeMessageHint: 'クォータ復旧後にタスクへ書き込むプロンプトです。',
      resumeMessageInvalid: 'このプロンプトは空にできません。',
      detectAllErrors: 'すべてのエラーを対象にする',
      detectAllErrorsHint: 'オンではあらゆる失敗をクォータ切れとみなします。',
      maxAttempts: '最大再開回数',
      maxAttemptsHint: '0 は無制限です。',
      maxAttemptsInvalid: '0 以上の整数を入力するか、空欄のままにしてください。',
      quotaPatterns: 'クォータ判定パターン',
      quotaPatternsHint: 'カンマ区切りの正規表現断片です。',
      quotaPatternsInvalid: 'カンマ区切りで 1 つ以上のパターンを入力するか、空欄のままにしてください。',
      overridden: '上書き済み',
      reset: 'デフォルトにリセット',
      unavailable: 'このプラグインは読み込まれていないため、現在設定できません。',
      readOnly: 'このデプロイメントでは設定は読み取り専用で保存されます。',
      saveFailed: 'デプロイがこれらの値を受け付けませんでした。修正のために残されています。',
      save: '保存',
      saving: '保存中…',
      discard: '変更を破棄',
      fixInvalidFields: '保存する前に、強調表示された項目を修正してください。',
      noChanges: '未保存の変更はありません。',
      summary: 'リセット時刻 {slots}',
      summaryFallback: 'クォータの復旧を待っています。',
    }

    var es = {
      title: 'Reanudación por cuota',
      description: 'Espera el restablecimiento de la cuota y reanuda la tarea interrumpida.',
      enabled: 'Activar la reanudación',
      enabledHint: 'Desactivado no se aparcan tareas ni se reanuda nada.',
      resetSlots: 'Franjas de reinicio',
      resetSlotsHint: 'Horas HH:MM separadas por comas. Se necesita al menos una.',
      resetSlotsInvalid: 'Formato incorrecto; usa HH:MM.',
      resumeMessage: 'Aviso de reanudación',
      resumeMessageHint: 'El texto que se escribe al reanudar la tarea.',
      resumeMessageInvalid: 'Este aviso no puede estar vacío.',
      detectAllErrors: 'Tratar todo error como cuota',
      detectAllErrorsHint: 'Puede producir falsos positivos.',
      maxAttempts: 'Reintentos máximos',
      maxAttemptsHint: '0 significa sin límite.',
      maxAttemptsInvalid: 'Introduce un entero de 0 o mayor, o deja el campo vacío.',
      quotaPatterns: 'Patrones de cuota',
      quotaPatternsHint: 'Fragmentos de expresión regular separados por comas.',
      quotaPatternsInvalid: 'Introduce uno o más patrones separados por comas, o deja el campo vacío.',
      overridden: 'Anulado',
      reset: 'Restablecer los valores predeterminados',
      unavailable: 'Este complemento no está cargado, por lo que no se puede configurar en este momento.',
      readOnly: 'Esta implementación almacena configuraciones de solo lectura.',
      saveFailed: 'El despliegue no aceptó estos valores; quedaron para que usted los corrigiera.',
      save: 'Guardar',
      saving: 'Guardando…',
      discard: 'Descartar cambios',
      fixInvalidFields: 'Corrige los campos marcados antes de guardar.',
      noChanges: 'No hay cambios sin guardar.',
      summary: 'Franjas {slots}',
      summaryFallback: 'Esperando el restablecimiento de la cuota.',
    }

    var fr = {
      title: 'Reprise automatique du quota',
      description: "Attend la réinitialisation du quota et reprend la tâche interrompue.",
      enabled: 'Activer la reprise',
      enabledHint: "Désactivé, aucune tâche n'est mise en attente.",
      resetSlots: 'Créneaux de réinitialisation',
      resetSlotsHint: 'Heures HH:MM séparées par des virgules. Au moins un est requis.',
      resetSlotsInvalid: 'Format invalide ; utilisez HH:MM.',
      resumeMessage: 'Message de reprise',
      resumeMessageHint: "Le texte injecté dans la tâche reprise.",
      resumeMessageInvalid: 'Ce message ne peut pas être vide.',
      detectAllErrors: 'Traiter toute erreur comme un quota',
      detectAllErrorsHint: 'Risque de faux positifs.',
      maxAttempts: 'Tentatives maximum',
      maxAttemptsHint: '0 signifie sans limite.',
      maxAttemptsInvalid: 'Saisissez un entier supérieur ou égal à 0, ou laissez le champ vide.',
      quotaPatterns: 'Motifs de quota',
      quotaPatternsHint: 'Fragments regex séparés par des virgules.',
      quotaPatternsInvalid: 'Saisissez un ou plusieurs motifs séparés par des virgules, ou laissez le champ vide.',
      overridden: 'Remplacé',
      reset: 'Réinitialiser aux valeurs par défaut',
      unavailable: "Ce plugin n'est pas chargé, il ne peut donc pas être configuré pour le moment.",
      readOnly: 'Ce déploiement stocke les paramètres en lecture seule.',
      saveFailed: "Le déploiement n'a pas accepté ces valeurs ; ils vous ont été laissés à corriger.",
      save: 'Enregistrer',
      saving: 'Sauvegarde…',
      discard: 'Abandonner les modifications',
      fixInvalidFields: 'Corrigez les champs signalés avant d’enregistrer.',
      noChanges: 'Aucune modification non enregistrée.',
      summary: 'Créneaux {slots}',
      summaryFallback: 'En attente de la réinitialisation du quota.',
    }

    var de = {
      title: 'Quota-Autofortsetzung',
      description: 'Wartet auf die Quota-Zurücksetzung und setzt die Aufgabe fort.',
      enabled: 'Autofortsetzung aktivieren',
      enabledHint: 'Ausgeschaltet wird nichts geparkt oder fortgesetzt.',
      resetSlots: 'Zurücksetzungszeiten',
      resetSlotsHint: 'HH:MM-Zeiten, durch Komma getrennt. Mindestens eine wird benötigt.',
      resetSlotsInvalid: 'Ungültiges Format; bitte HH:MM verwenden.',
      resumeMessage: 'Fortsetzungstext',
      resumeMessageHint: 'Der Text, der in die Aufgabe geschrieben wird.',
      resumeMessageInvalid: 'Dieser Text darf nicht leer sein.',
      detectAllErrors: 'Alle Fehler als Quota werten',
      detectAllErrorsHint: 'Erhöht das Risiko von Fehlalarmen.',
      maxAttempts: 'Maximale Versuche',
      maxAttemptsHint: '0 bedeutet unbegrenzt.',
      maxAttemptsInvalid: 'Gib eine ganze Zahl von 0 oder mehr ein oder lasse das Feld leer.',
      quotaPatterns: 'Quota-Muster',
      quotaPatternsHint: 'Durch Komma getrennte Regex-Fragmente.',
      quotaPatternsInvalid: 'Gib ein oder mehrere durch Komma getrennte Muster ein oder lasse das Feld leer.',
      overridden: 'Überschrieben',
      reset: 'Auf Standard zurücksetzen',
      unavailable: 'Dieses Plugin ist nicht geladen und kann daher derzeit nicht konfiguriert werden.',
      readOnly: 'Diese Bereitstellung speichert Einstellungen schreibgeschützt.',
      saveFailed: 'Die Bereitstellung hat diese Werte nicht akzeptiert. Sie mussten sie korrigieren.',
      save: 'Speichern',
      saving: 'Speichern…',
      discard: 'Änderungen verwerfen',
      fixInvalidFields: 'Korrigiere die markierten Felder vor dem Speichern.',
      noChanges: 'Es gibt keine ungespeicherten Änderungen.',
      summary: 'Zeiten {slots}',
      summaryFallback: 'Wartet auf die Quota-Zurücksetzung.',
    }

    var ru = {
      title: 'Автовозобновление квоты',
      description: 'Ждёт сброса квоты и продолжает прерванную задачу.',
      enabled: 'Включить автовозобновление',
      enabledHint: 'Если выключено, задачи не ставятся на паузу.',
      resetSlots: 'Время сброса',
      resetSlotsHint: 'Часы HH:MM через запятую. Нужен хотя бы один.',
      resetSlotsInvalid: 'Неверный формат; используйте HH:MM.',
      resumeMessage: 'Сообщение для продолжения',
      resumeMessageHint: 'Текст, который пишется в задачу.',
      resumeMessageInvalid: 'Этот текст не может быть пустым.',
      detectAllErrors: 'Считать любую ошибку квотой',
      detectAllErrorsHint: 'Риск ложных срабатываний.',
      maxAttempts: 'Максимум попыток',
      maxAttemptsHint: '0 — без ограничений.',
      maxAttemptsInvalid: 'Введите целое число 0 или больше либо оставьте поле пустым.',
      quotaPatterns: 'Шаблоны квоты',
      quotaPatternsHint: 'Фрагменты регулярных выражений через запятую.',
      quotaPatternsInvalid: 'Введите один или несколько шаблонов через запятую либо оставьте поле пустым.',
      overridden: 'Переопределено',
      reset: 'Сбросить настройки по умолчанию',
      unavailable: 'Этот плагин не загружен, поэтому его невозможно настроить прямо сейчас.',
      readOnly: 'В этом развертывании параметры сохраняются только для чтения.',
      saveFailed: 'Развертывание не приняло эти значения; их оставили вам на исправление.',
      save: 'Сохранить',
      saving: 'Сохранение…',
      discard: 'Отменить изменения',
      fixInvalidFields: 'Исправьте отмеченные поля перед сохранением.',
      noChanges: 'Нет несохранённых изменений.',
      summary: 'Время сброса {slots}',
      summaryFallback: 'Ожидание сброса квоты.',
    }

    var pt = {
      title: 'Retomada automática de cota',
      description: 'Aguarda a reposição da cota e retoma a tarefa interrompida.',
      enabled: 'Ativar a retomada',
      enabledHint: 'Desativado, nada é colocado em espera.',
      resetSlots: 'Faixas de reposição',
      resetSlotsHint: 'Horários HH:MM separados por vírgula. É preciso ao menos um.',
      resetSlotsInvalid: 'Formato inválido; use HH:MM.',
      resumeMessage: 'Mensagem de retomada',
      resumeMessageHint: 'O texto escrito na tarefa retomada.',
      resumeMessageInvalid: 'Esta mensagem não pode ficar vazia.',
      detectAllErrors: 'Tratar qualquer erro como cota',
      detectAllErrorsHint: 'Risco de falsos positivos.',
      maxAttempts: 'Máximo de tentativas',
      maxAttemptsHint: '0 significa sem limite.',
      maxAttemptsInvalid: 'Informe um número inteiro de 0 ou mais, ou deixe o campo vazio.',
      quotaPatterns: 'Padrões de cota',
      quotaPatternsHint: 'Fragmentos regex separados por vírgula.',
      quotaPatternsInvalid: 'Informe um ou mais padrões separados por vírgula, ou deixe o campo vazio.',
      overridden: 'Substituído',
      reset: 'Redefinir para o padrão',
      unavailable: 'Este plugin não está carregado, portanto não pode ser configurado agora.',
      readOnly: 'Esta implantação armazena configurações somente leitura.',
      saveFailed: 'A implantação não aceitou estes valores; eles foram deixados para você corrigir.',
      save: 'Salvar',
      saving: 'Salvando…',
      discard: 'Descartar alterações',
      fixInvalidFields: 'Corrija os campos destacados antes de salvar.',
      noChanges: 'Não há alterações não salvas.',
      summary: 'Faixas {slots}',
      summaryFallback: 'Aguardando a reposição da cota.',
    }

    /**
     * Parse a comma-separated list of clock slots.
     * @param {string} text Raw user input.
     * @returns {{ok: boolean, value?: string[]}} Parse outcome.
     */
    function parseSlots(text) {
      var parts = String(text == null ? '' : text)
        .split(/[,，;；\s]+/)
        .map(function (part) { return part.trim() })
        .filter(Boolean)
      if (!parts.length) return { ok: false }
      var slots = []
      for (var i = 0; i < parts.length; i++) {
        var part = parts[i]
        if (!/^\d{2}:\d{2}$/.test(part)) return { ok: false }
        var pieces = part.split(':')
        var hours = Number(pieces[0])
        var minutes = Number(pieces[1])
        if (hours > 23 || minutes > 59) return { ok: false }
        var slot = String(hours).padStart(2, '0') + ':' + String(minutes).padStart(2, '0')
        if (slots.indexOf(slot) < 0) slots.push(slot)
      }
      if (!slots.length) return { ok: false }
      return { ok: true, value: slots }
    }

    /**
     * Render a slot list as editable text.
     * @param {unknown} value Slot list.
     * @returns {string} Comma-separated slots.
     */
    function formatSlots(value) {
      return Array.isArray(value) ? value.join(', ') : ''
    }

    /**
     * Render a list of strings as editable text.
     * @param {unknown} value String list.
     * @returns {string} Comma-separated strings.
     */
    function formatList(value) {
      return Array.isArray(value) ? value.join(', ') : ''
    }

    /**
     * Split a comma-separated list, keeping the empty result for an empty field.
     * @param {string} text Raw user input.
     * @returns {string[]} Trimmed entries.
     */
    function splitList(text) {
      return String(text == null ? '' : text)
        .split(/[,，;；\n]+/)
        .map(function (part) { return part.trim() })
        .filter(Boolean)
    }

    /**
     * Build the field specifications of the settings form.
     * @returns {Array<object>} Field specs.
     */
    function buildSpecs() {
      return [
        {
          field: 'enabled',
          format: function (value) { return value === true ? 'true' : 'false' },
          parse: function (text) {
            if (text === 'true') return { kind: 'set', value: true }
            if (text === 'false') return { kind: 'set', value: false }
            return undefined
          },
        },
        {
          field: 'detectAllErrors',
          format: function (value) { return value === true ? 'true' : 'false' },
          parse: function (text) {
            if (text === 'true') return { kind: 'set', value: true }
            if (text === 'false') return { kind: 'set', value: false }
            return undefined
          },
        },
        {
          field: 'resetSlots',
          format: formatSlots,
          parse: function (text) {
            var parsed = parseSlots(text)
            if (!parsed.ok) return undefined
            return { kind: 'set', value: parsed.value }
          },
        },
        {
          field: 'quotaPatterns',
          format: formatList,
          parse: function (text) {
            return { kind: 'set', value: splitList(text) }
          },
        },
        {
          field: 'resumeMessage',
          format: function (value) { return typeof value === 'string' ? value : '' },
          parse: function (text) { return { kind: 'set', value: String(text) } },
        },
        {
          field: 'maxAttempts',
          format: function (value) { return typeof value === 'number' ? String(value) : '0' },
          parse: function (text) {
            var trimmed = String(text == null ? '' : text).trim()
            if (!trimmed) return { kind: 'clear' }
            var parsed = Number(trimmed)
            if (!Number.isFinite(parsed) || parsed < 0) return undefined
            return { kind: 'set', value: Math.floor(parsed) }
          },
        },
      ]
    }

    /**
     * Compare two projected states one level deep.
     *
     * The host reads the snapshot with `useSyncExternalStoreWithSelector`,
     * which compares snapshots with `Object.is`. A projection that builds a
     * fresh object on every call would therefore report a change on every
     * read and re-render the page continuously, so the store keeps the last
     * snapshot until a value actually differs.
     * @param {object} left Previous state.
     * @param {object} right Next state.
     * @returns {boolean} True when both states hold the same values.
     */
    function shallowEqual(left, right) {
      if (left === right) return true
      if (!left || !right) return false
      var leftKeys = Object.keys(left)
      var rightKeys = Object.keys(right)
      if (leftKeys.length !== rightKeys.length) return false
      for (var i = 0; i < leftKeys.length; i++) {
        var key = leftKeys[i]
        var leftValue = left[key]
        var rightValue = right[key]
        if (leftValue === rightValue) continue
        if (leftValue && rightValue && typeof leftValue === 'object' && typeof rightValue === 'object') {
          if (shallowEqual(leftValue, rightValue)) continue
        }
        return false
      }
      return true
    }

    /**
     * A local copy of the host settings form model: staged edits, an operation
     * plan, and a save that writes through the namespace's config form.
     */
    var QuotaSettingsModel = class {
      /**
       * @param {object} scope Config form scope of the settings namespace.
       * @param {Array<object>} specs Field specifications.
       */
      constructor(scope, specs) {
        this.scope = scope
        this.specs = new Map(specs.map(function (spec) { return [spec.field, spec] }))
        this.staged = new Map()
        this.listeners = new Set()
        this.baseline = null
        this.saving = false
        this.failed = false
        this.unsubscribe = scope.subscribe(function () { this.publish() }.bind(this))
      }

      /**
       * Subscribe to the projected state.
       * @param {() => object} projection State projection.
       * @returns {{getSnapshot: () => object, subscribe: (listener: () => void) => (() => void)}} Store.
       */
      bind(projection) {
        var self = this
        var cached = null
        var snapshot = function () {
          var next = projection()
          if (cached === null || !shallowEqual(cached, next)) cached = next
          return cached
        }
        return {
          getSnapshot: snapshot,
          subscribe: function (listener) {
            self.listeners.add(listener)
            return function () { self.listeners.delete(listener) }
          },
        }
      }

      /**
       * Read the current config form snapshot.
       * @returns {object} Config form snapshot.
       */
      snapshot() {
        return this.scope.getSnapshot()
      }

      /**
       * Compute the form shell state.
       * @returns {object} Shell state.
       */
      shell() {
        var snapshot = this.snapshot()
        var plan = this.plan()
        return {
          available: snapshot.status === 'ready',
          writable: snapshot.writable,
          dirty: plan.length > 0,
          invalid: plan.some(function (entry) { return entry.op === undefined }),
          saving: this.saving,
          failed: this.failed,
        }
      }

      /**
       * Read one field's projected state.
       * @param {string} field Field name.
       * @returns {{text: string, overridden: boolean, invalid: boolean}} Field state.
       */
      field(field) {
        var staged = this.staged.get(field)
        var spec = this.spec(field)
        if (staged === undefined) {
          return {
            text: spec.format(this.sectionValue(field)),
            overridden: this.stored(field),
            invalid: false,
          }
        }
        var parsed = staged.clear ? { kind: 'clear' } : spec.parse(staged.text)
        return {
          text: staged.text,
          overridden: parsed !== undefined && parsed.kind === 'set',
          invalid: parsed === undefined,
        }
      }

      /**
       * Build the actions the form uses.
       * @returns {object} Form actions.
       */
      actions() {
        var self = this
        return {
          edit: function (field, text) { self.stage(field, { text: text, clear: false }) },
          resetField: function (field) {
            self.stage(field, { text: self.spec(field).format(self.baseValue(field)), clear: true })
          },
          save: function () { return self.save() },
          discard: function () { self.discard() },
        }
      }

      /**
       * Write the staged edits through the namespace config form.
       * @returns {Promise<boolean>} True when the deployment accepted the values.
       */
      save() {
        var self = this
        var plan = this.plan()
        if (!plan.length) return Promise.resolve(false)
        if (this.saving) return Promise.resolve(false)
        if (!this.snapshot().writable) return Promise.resolve(false)
        if (plan.some(function (entry) { return entry.op === undefined })) return Promise.resolve(false)
        var ops = []
        plan.forEach(function (entry) {
          if (entry.op !== undefined) ops.push(entry.op)
        })
        if (!ops.length) return Promise.resolve(false)
        this.saving = true
        this.failed = false
        this.publish()
        return Promise.resolve(this.scope.mutate(ops, this.baseline ? this.baseline.revision : undefined))
          .then(function (accepted) {
            if (accepted) {
              self.staged.clear()
              self.baseline = undefined
            }
            self.failed = !accepted
            self.saving = false
            self.publish()
            return accepted
          })
          .catch(function () {
            self.failed = true
            self.saving = false
            self.publish()
            return false
          })
      }

      /**
       * Drop every staged edit.
       * @returns {void}
       */
      discard() {
        if (this.staged.size === 0 && !this.failed) return
        this.staged.clear()
        this.baseline = undefined
        this.failed = false
        this.publish()
      }

      /**
       * Release the model subscription.
       * @returns {void}
       */
      dispose() {
        if (this.unsubscribe) this.unsubscribe()
        this.listeners.clear()
        this.staged.clear()
      }

      /**
       * Build the write plan of the staged edits.
       * @returns {Array<object>} Planned operations.
       */
      plan() {
        var self = this
        var entries = []
        this.staged.forEach(function (staged, field) {
          var spec = self.spec(field)
          if (staged.clear) {
            if (self.stored(field)) {
              entries.push({ field: field, op: { op: 'unset', path: [field] } })
            }
            return
          }
          if (staged.text === spec.format(self.sectionValue(field))) return
          var parsed = spec.parse(staged.text)
          if (parsed === undefined) {
            entries.push({ field: field })
            return
          }
          if (parsed.kind === 'clear') {
            entries.push({ field: field, op: { op: 'unset', path: [field] } })
            return
          }
          entries.push({ field: field, op: { op: 'set', path: [field], value: parsed.value } })
        })
        return entries
      }

      /**
       * Stage one edit.
       * @param {string} field Field name.
       * @param {{text: string, clear: boolean}} value Staged value.
       * @returns {void}
       */
      stage(field, value) {
        if (!this.baseline) this.baseline = this.snapshot()
        this.staged.set(field, value)
        this.failed = false
        this.publish()
      }

      /**
       * Read one field specification.
       * @param {string} field Field name.
       * @returns {object} Field specification.
       */
      spec(field) {
        var spec = this.specs.get(field)
        if (spec === undefined) throw new Error('quota-autoresume settings have no field ' + field)
        return spec
      }

      /**
       * Read the effective value of one field.
       * @param {string} field Field name.
       * @returns {unknown} Field value.
       */
      sectionValue(field) {
        var value = this.snapshot().value
        return value ? value[field] : undefined
      }

      /**
       * Read the saved value of one field, ignoring any staged edit.
       * @param {string} field Field name.
       * @returns {unknown} Saved field value.
       */
      savedValue(field) {
        return this.sectionValue(field)
      }

      /**
       * Read the default value of one field.
       * @param {string} field Field name.
       * @returns {unknown} Field value.
       */
      baseValue(field) {
        var value = this.snapshot().base
        return value ? value[field] : undefined
      }

      /**
       * Report whether the user layer already holds one field.
       * @param {string} field Field name.
       * @returns {boolean} True when the field is user-overridden.
       */
      stored(field) {
        var user = this.snapshot().user
        return user !== undefined && user !== null && Object.prototype.hasOwnProperty.call(user, field)
      }

      /**
       * Publish the projected state.
       * @returns {void}
       */
      publish() {
        this.listeners.forEach(function (listener) { listener() })
      }
    }

    /** Styles of the plugin controls, copied from the host markup and renamed. */
    var STYLE_TEXT = [
      '.dsh-quota-form{display:flex;flex-direction:column}',
      '.dsh-quota-note{margin:0 0 12px;font-size:12px;line-height:1.5;color:var(--dsw-alias-label-tertiary)}',
      '.dsh-quota-field{display:flex;flex-direction:column;gap:6px;padding:12px 0}',
      '.dsh-quota-fields{display:flex;flex-direction:column}',
      '.dsh-quota-field+.dsh-quota-field{border-top:.5px solid var(--dsw-alias-border-l2)}',
      '.dsh-quota-head{display:flex;align-items:center;gap:8px}',
      '.dsh-quota-label-group{display:flex;align-items:center;gap:4px;flex:1;min-width:0}',
      '.dsh-quota-label{flex:1;min-width:0;font-size:13px;font-weight:500;line-height:1.5;color:var(--dsw-alias-label-primary)}',
      '.dsh-quota-badges{display:inline-flex;align-items:center;gap:8px}',
      '.dsh-quota-badge{display:inline-flex;align-items:center;padding:1px 6px;border-radius:var(--dsw-radius-xs);font-size:11px;line-height:1.5;color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-layer-3)}',
      '.dsh-quota-reset{border:none;background:none;padding:0;font:inherit;font-size:12px;line-height:1.5;color:var(--dsw-alias-label-secondary);cursor:pointer}',
      '.dsh-quota-input{height:34px;padding:0 12px;border:.5px solid var(--dsw-alias-border-l4);border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-layer-3);font:inherit;font-size:13px;line-height:1.5;color:var(--dsw-alias-label-primary)}',
      '.dsh-quota-input:focus-visible{outline:none;border-color:var(--dsw-alias-state-business-primary)}',
      '.dsh-quota-input:disabled{color:var(--dsw-alias-label-tertiary);cursor:default}',
      '.dsh-quota-input[aria-invalid=true]{border-color:var(--dsw-alias-state-error-primary)}',
      '.dsh-quota-hint{margin:0;font-size:12px;line-height:1.5;color:var(--dsw-alias-label-tertiary)}',
      '.dsh-quota-invalid{margin:0;font-size:12px;line-height:1.5;color:var(--dsw-alias-state-error-primary)}',
      '.dsh-quota-switch{box-sizing:border-box;position:relative;flex:0 0 auto;width:36px;height:20px;padding:2px;border:0;border-radius:999px;background:var(--dsw-alias-border-l3);cursor:pointer}',
      '.dsh-quota-switch[aria-checked=true]{background:var(--dsw-alias-brand-primary)}',
      '.dsh-quota-switch:disabled{cursor:default;opacity:.5}',
      '.dsh-quota-switch:focus-visible{outline:var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));outline-offset:2px}',
      '.dsh-quota-thumb{display:block;width:16px;height:16px;border-radius:50%;background:var(--dsw-alias-label-primary-foreground);transition:transform .12s ease}',
      '.dsh-quota-switch[aria-checked=false] .dsh-quota-thumb{background:var(--dsw-alias-switch-thumb)}',
      '.dsh-quota-switch[aria-checked=true] .dsh-quota-thumb{transform:translate(16px)}',
      '.dsh-quota-footer{display:flex;align-items:center;gap:8px;padding-top:16px}',
      '.dsh-quota-failed{flex:1;min-width:0;margin:0;font-size:12px;line-height:1.5;color:var(--dsw-alias-state-error-primary)}',
      '.dsh-quota-save{appearance:none;border:1px solid transparent;border-radius:var(--dsw-radius-md);padding:5px 14px;font:inherit;font-size:13px;line-height:1.5;cursor:pointer;background:var(--dsw-alias-label-primary);color:var(--dsw-alias-bg-layer-3)}',
      '.dsh-quota-discard{appearance:none;border:1px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-md);padding:5px 14px;font:inherit;font-size:13px;line-height:1.5;cursor:pointer;background:transparent;color:var(--dsw-alias-label-secondary)}',
      '.dsh-quota-discard:disabled{opacity:.4;cursor:default}',
      '.dsh-quota-discard:focus-visible{outline:var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color);outline-offset:1px}',
      '.dsh-quota-save:disabled{opacity:.4;cursor:default}',
      '.dsh-quota-save:focus-visible{outline:var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));outline-offset:1px}',
    ].join('\n')

    /**
     * Render the plugin styles as a React element, so unmounting removes them.
     * @returns {object} React element.
     */
    function QuotaStyles() {
      return React.createElement('style', { 'data-plugin-css': 'quota-autoresume' }, STYLE_TEXT)
    }

    /**
     * A local copy of the host switch control.
     * @param {object} props Switch props.
     * @returns {object} React element.
     */
    function QuotaSwitch(props) {
      return React.createElement(
        'button',
        {
          type: 'button',
          role: 'switch',
          'aria-checked': props.checked,
          'aria-labelledby': props.labelledBy,
          'aria-label': props.labelledBy ? undefined : props.label,
          title: props.title,
          disabled: props.disabled,
          className: 'dsh-quota-switch',
          onClick: function () { props.onChange(!props.checked) },
        },
        React.createElement('span', { className: 'dsh-quota-thumb' }),
      )
    }

    /**
     * A local copy of the host settings value field.
     * @param {object} props Field props.
     * @returns {object} React element.
     */
    function QuotaField(props) {
      var id = props.id
      var messageId = id + '-message'
      var hintId = id + '-hint'
      var describedBy = []
      if (props.hint) describedBy.push(hintId)
      if (props.invalid) describedBy.push(messageId)
      return React.createElement(
        'div',
        { className: 'dsh-quota-field' },
        React.createElement(
          'div',
          { className: 'dsh-quota-head' },
          React.createElement(
            'div',
            { className: 'dsh-quota-label-group' },
            React.createElement('label', { className: 'dsh-quota-label', htmlFor: id }, props.label),
          ),
          props.overridden
            ? React.createElement(
              'span',
              { className: 'dsh-quota-badges' },
              React.createElement('span', { className: 'dsh-quota-badge' }, props.overriddenLabel),
              React.createElement(
                'button',
                {
                  type: 'button',
                  className: 'dsh-quota-reset',
                  disabled: props.disabled,
                  onClick: props.onReset,
                },
                props.resetLabel,
              ),
            )
            : null,
        ),
        React.createElement('input', {
          id: id,
          className: 'dsh-quota-input',
          type: 'text',
          inputMode: props.numeric ? 'numeric' : undefined,
          value: props.text,
          placeholder: props.placeholder,
          disabled: props.disabled,
          'aria-invalid': props.invalid ? true : undefined,
          'aria-describedby': describedBy.length ? describedBy.join(' ') : undefined,
          onChange: function (event) { props.onEdit(event.target.value) },
        }),
        props.hint
          ? React.createElement('p', { id: hintId, className: 'dsh-quota-hint' }, props.hint)
          : null,
        props.invalid
          ? React.createElement('p', { id: messageId, className: 'dsh-quota-invalid', role: 'status' }, props.invalidLabel)
          : null,
      )
    }

    /**
     * A local copy of the host settings form shell.
     * @param {object} props Form props.
     * @returns {object} React element.
     */
    function QuotaForm(props) {
      var state = props.state
      if (!state.available) {
        return React.createElement(
          'div',
          { className: 'dsh-quota-form' },
          React.createElement(QuotaStyles),
          React.createElement('p', { className: 'dsh-quota-note', role: 'status' }, props.labels.unavailable),
        )
      }
      var saveDisabled = !state.dirty || state.invalid || state.saving
      var discardDisabled = !state.dirty
      return React.createElement(
        'div',
        { className: 'dsh-quota-form' },
        React.createElement(QuotaStyles),
        state.writable
          ? null
          : React.createElement('p', { className: 'dsh-quota-note', role: 'status' }, props.labels.readOnly),
        // The fields arrive as an array, because createElement only treats the
        // third argument as a child.
        React.createElement(
          'div',
          { className: 'dsh-quota-fields' },
          props.children,
        ),
        React.createElement(
          'div',
          { className: 'dsh-quota-footer' },
          state.failed
            ? React.createElement('p', { className: 'dsh-quota-failed', role: 'status' }, props.labels.saveFailed)
            : null,
          state.invalid
            ? React.createElement('p', { className: 'dsh-quota-note', role: 'status' }, props.labels.fixInvalidFields)
            : null,
          !state.dirty && !state.invalid
            ? React.createElement('p', { className: 'dsh-quota-note', role: 'status' }, props.labels.noChanges)
            : null,
          React.createElement(
            'button',
            {
              type: 'button',
              className: 'dsh-quota-discard',
              disabled: discardDisabled,
              onClick: props.onDiscard,
            },
            props.labels.discard,
          ),
          React.createElement(
            'button',
            {
              type: 'button',
              className: 'dsh-quota-save',
              disabled: saveDisabled,
              onClick: props.onSave,
            },
            state.saving ? props.labels.saving : props.labels.save,
          ),
        ),
      )
    }

    /**
     * Build the labels the settings form expects.
     * @param {(key: string) => string} t Translation function.
     * @returns {object} Form labels.
     */
    function formLabels(t) {
      return {
        unavailable: t('unavailable'),
        readOnly: t('readOnly'),
        saveFailed: t('saveFailed'),
        save: t('save'),
        saving: t('saving'),
        discard: t('discard'),
        fixInvalidFields: t('fixInvalidFields'),
        noChanges: t('noChanges'),
      }
    }

    /**
     * Controller around the settings form model of this plugin row.
     * @param {object} scope Config form scope of the settings namespace.
     */
    var QuotaSettingsForm = class {
      constructor(scope) {
        this.form = new QuotaSettingsModel(scope, buildSpecs())
        var self = this
        this.state = this.form.bind(function () {
          return {
            ...self.form.shell(),
            enabled: self.form.field('enabled'),
            detectAllErrors: self.form.field('detectAllErrors'),
            resetSlots: self.form.field('resetSlots'),
            quotaPatterns: self.form.field('quotaPatterns'),
            resumeMessage: self.form.field('resumeMessage'),
            maxAttempts: self.form.field('maxAttempts'),
            // The saved slots, used by the row summary so an unsaved edit
            // never shows up in the row title.
            savedResetSlots: formatSlots(self.form.savedValue('resetSlots')),
          }
        })
      }
      inject() {
        return { hooks: { quotaSettings: this.state }, ...this.form.actions() }
      }
      dispose() {
        this.form.dispose()
      }
    }

    /**
     * Render the plugin row configuration page.
     * @param {object} props Slot props.
     * @returns {object} React element.
     */
    function QuotaSettings(props) {
      var t = props.t
      var state = props.useQuotaSettings(function (snapshot) { return snapshot })
      if (props.view === 'summary') {
        // The summary shows the saved slots, not a staged edit, so an unsaved
        // change never leaks into the row title.
        var slots = state.savedResetSlots
        return slots ? t('summary').replace('{slots}', slots) : t('summaryFallback')
      }
      var disabled = !state.writable || state.saving
      var fields = [
        React.createElement(
          'div',
          { className: 'dsh-quota-field' },
          React.createElement(
            'div',
            { className: 'dsh-quota-head' },
            React.createElement(
              'div',
              { className: 'dsh-quota-label-group' },
              React.createElement('label', { className: 'dsh-quota-label', id: 'quota-enabled-label' }, t('enabled')),
            ),
            React.createElement(QuotaSwitch, {
              checked: state.enabled.text === 'true',
              disabled: disabled,
              label: t('enabled'),
              labelledBy: 'quota-enabled-label',
              onChange: function (next) { props.edit('enabled', next ? 'true' : 'false') },
            }),
          ),
          React.createElement('p', { className: 'dsh-quota-hint', id: 'quota-enabled-hint' }, t('enabledHint')),
        ),
        React.createElement(
          'div',
          { className: 'dsh-quota-field' },
          React.createElement(
            'div',
            { className: 'dsh-quota-head' },
            React.createElement(
              'div',
              { className: 'dsh-quota-label-group' },
              React.createElement('label', { className: 'dsh-quota-label', id: 'quota-detect-all-label' }, t('detectAllErrors')),
            ),
            React.createElement(QuotaSwitch, {
              checked: state.detectAllErrors.text === 'true',
              disabled: disabled,
              label: t('detectAllErrors'),
              labelledBy: 'quota-detect-all-label',
              onChange: function (next) { props.edit('detectAllErrors', next ? 'true' : 'false') },
            }),
          ),
          React.createElement('p', { className: 'dsh-quota-hint', id: 'quota-detect-all-hint' }, t('detectAllErrorsHint')),
        ),
        React.createElement(QuotaField, {
          id: 'quota-reset-slots',
          label: t('resetSlots'),
          hint: t('resetSlotsHint'),
          overriddenLabel: t('overridden'),
          resetLabel: t('reset'),
          invalidLabel: t('resetSlotsInvalid'),
          numeric: false,
          disabled: disabled,
          text: state.resetSlots.text,
          overridden: state.resetSlots.overridden,
          invalid: state.resetSlots.invalid,
          onEdit: function (text) { props.edit('resetSlots', text) },
          onReset: function () { props.resetField('resetSlots') },
        }),
        React.createElement(QuotaField, {
          id: 'quota-max-attempts',
          label: t('maxAttempts'),
          hint: t('maxAttemptsHint'),
          overriddenLabel: t('overridden'),
          resetLabel: t('reset'),
          invalidLabel: t('maxAttemptsInvalid'),
          numeric: true,
          disabled: disabled,
          text: state.maxAttempts.text,
          overridden: state.maxAttempts.overridden,
          invalid: state.maxAttempts.invalid,
          onEdit: function (text) { props.edit('maxAttempts', text) },
          onReset: function () { props.resetField('maxAttempts') },
        }),
        React.createElement(QuotaField, {
          id: 'quota-patterns',
          label: t('quotaPatterns'),
          hint: t('quotaPatternsHint'),
          overriddenLabel: t('overridden'),
          resetLabel: t('reset'),
          invalidLabel: t('quotaPatternsInvalid'),
          numeric: false,
          disabled: disabled,
          text: state.quotaPatterns.text,
          overridden: state.quotaPatterns.overridden,
          invalid: state.quotaPatterns.invalid,
          onEdit: function (text) { props.edit('quotaPatterns', text) },
          onReset: function () { props.resetField('quotaPatterns') },
        }),
        React.createElement(QuotaField, {
          id: 'quota-resume-message',
          label: t('resumeMessage'),
          hint: t('resumeMessageHint'),
          overriddenLabel: t('overridden'),
          resetLabel: t('reset'),
          invalidLabel: t('resumeMessageInvalid'),
          numeric: false,
          disabled: disabled,
          text: state.resumeMessage.text,
          overridden: state.resumeMessage.overridden,
          invalid: state.resumeMessage.invalid,
          onEdit: function (text) { props.edit('resumeMessage', text) },
          onReset: function () { props.resetField('resumeMessage') },
        }),
      ]
      return React.createElement(
        QuotaForm,
        {
          labels: formLabels(t),
          state: state,
          onSave: props.save,
          onDiscard: props.discard,
          children: fields,
        },
      )
    }

    /**
     * Client entry point.
     * @param {object} ctx Client context.
     * @returns {void}
     */
    function apply(ctx) {
      ctx.effect(function () {
        return ctx.locale.register(NS, { zh: zh, en: en, ja: ja, es: es, fr: fr, de: de, ru: ru, pt: pt })
      }, 'quota-autoresume: dictionaries')

      ctx.effect(function () {
        // The model subscribes to the config form in its constructor, so it is
        // created and disposed inside one effect to keep both lifetimes equal.
        var settings = new QuotaSettingsForm(ctx.configForms.get(NS))
        var unregister = ctx.configForms.whileServed([NS], function () {
          return ctx.slots.inject('plugins.row.config', function () {
            return ctx.slots.register(
              {
                name: 'plugins.row.config',
                key: ROW_KEY,
                locale: NS,
                inject: function () { return settings.inject() },
              },
              QuotaSettings,
            )
          })
        })
        return function () {
          if (typeof unregister === 'function') unregister()
          settings.dispose()
        }
      }, 'quota-autoresume: row configuration page')
    }

    exports.NS = NS
    exports.apply = apply
    exports.inject = ['slots', 'locale', 'configForms']
    return module.exports
  },
})
