const oppLado = (lado) => {
    if (lado === "Impar") return "Par";
    else if (lado === "Par") return "Impar";
    return lado;
}
class numerador {
    constructor(topologyJsons, broadcastClients) {
        this.secciones = {}
        this.cvs = {}
        this.trenes = {}
        this.bloqueos = {}
        this.señales = {}
        this.contador = 0;
        this.cvs_definidos = {};
        this.ids_normalizados_secciones = {};
        const normalizeId = (id, id_dep) => {
            if (!id.includes(":"))
                return `${id_dep}:${id}`;
            return id;
        };
        const normalizeConnections = (conexiones, id_dep) => {
            for (const lado of ["Impar", "Par"]) {
                if (!conexiones[lado]) conexiones[lado] = [];
                for (let i = 0; i < conexiones[lado].length; i++) {
                    let conex = conexiones[lado][i];
                    if (!conex.Id)
                        conex = { Id: conex };
                    conex.Id = normalizeId(conex.Id, id_dep);
                    conexiones[lado][i] = conex;
                }
            }
        };
        for (const json of topologyJsons) {
            for (const [dep_id, dependencia] of Object.entries(json.Dependencias)) {
                if (dependencia.Controlada === false) continue;
                for (const [id, sec] of Object.entries(dependencia.Secciones)) {
                    const full_id = dep_id+":"+id;
                    if (sec.Tipo === "Aguja" && !sec.Conexiones) {
                        sec.Conexiones = {};
                        sec.Conexiones[sec.Lado] = sec.SeccionesTalón;
                        sec.Conexiones[oppLado(sec.Lado)] = sec.SecciónPunta ? [sec.SecciónPunta] : [];
                    }
                    this.ids_normalizados_secciones[full_id] = full_id;
                    if (sec.CV)
                        sec.CV = normalizeId(sec.CV, dep_id);
                    if (sec.Bloqueo)
                        sec.Bloqueo = normalizeId(sec.Bloqueo, dep_id);
                    normalizeConnections(sec.Conexiones, dep_id);
                    sec.Trenes = [];
                    sec.TrenReservado = null;
                    this.secciones[full_id] = sec;
                    if (sec.Alias) {
                        this.secciones[sec.Alias] = sec;
                        this.ids_normalizados_secciones[sec.Alias] = full_id;
                    }
                }
                for (const blq of dependencia.Bloqueos ?? []) {
                    const full_id = `${dep_id}:${blq.Colateral}${blq.Vía ?? ""}`
                    this.bloqueos[full_id] = blq;
                }
                for (const [id, sig] of Object.entries(dependencia.Señales)) {
                    // Las indicadoras (agujas, dirección, salida) no protegen rutas y pueden compartir
                    // posición con una señal real: no intervienen en las reservas
                    if (sig.Clase === "Indicadora") continue;
                    const full_id = dep_id+":"+id;
                    sig.Sección = normalizeId(sig.Sección, dep_id);
                    const sec = this.secciones[sig.Sección];
                    if (!sec) continue;
                    if (!sig.Pin) sig.Pin = 0;
                    if (!sec.Señales) sec.Señales = {Impar: [], Par: []};
                    while (sec.Señales[sig.Lado].length <= sig.Pin) {
                        sec.Señales[sig.Lado].push(null);
                    }
                    sec.Señales[sig.Lado][sig.Pin] = full_id;
                    this.señales[full_id] = sig;
                }
                for (const [id, cv] of Object.entries(dependencia.CVs)) {
                    const full_id = dep_id+":"+id;
                    cv.Id = full_id;
                    this.cvs_definidos[full_id] = cv;
                    this.cvs[full_id] = {Conexiones: {Par: [], Impar: []}, Trenes: [], Secciones: [], Id: full_id};
                    if (cv.Alias) {
                        this.cvs_definidos[cv.Alias] = cv;
                        this.cvs[cv.Alias] = this.cvs[full_id];
                    }
                }
            }
        }
        for (const [id, sec] of Object.entries(this.secciones)) {
            if (this.ids_normalizados_secciones[id] !== id) continue;
            const id_cv = this.getIdCV(id, sec);
            if (!id_cv) continue;
            this.cvs[id_cv].Secciones.push(id);
            for (const lado of ["Impar", "Par"]) {
                for (const conex of sec.Conexiones[lado]) {
                    const id_cv2 = this.getIdCV(conex.Id);
                    if (!id_cv2) {

                    } else if (id_cv !== id_cv2) {
                        this.cvs[id_cv].Conexiones[lado].push({...conex, IdPropio: id, IdCV: id_cv2});
                    }
                }
            }
        }
        this.broadcastClients = broadcastClients;
        this.oyentes = [];
    }
    // fn() is called after every change of the trains (e.g. by the enrutador).
    suscribir(fn) {
        this.oyentes.push(fn);
    }
    getIdCV(idSeccion) {
        const sec = this.secciones[idSeccion];
        if (!sec)
            return null;
        let id_cv = idSeccion;
        if (sec.CV)
            id_cv = sec.CV;
        if (this.cvs_definidos[id_cv]) {
            return this.cvs_definidos[id_cv].Id;
        }
        return null;
    }
    send(idSecciones) {
        if (!idSecciones || idSecciones.length === 0) return;
        const list = [];
        for (const idSeccion of idSecciones) {
            const sec = this.secciones[idSeccion];
            const trenes = [];
            const cv = this.cvs[this.getIdCV(idSeccion)];
            if (cv)
                trenes.push(...cv.Trenes);
            if (sec.TrenReservado) trenes.push(sec.TrenReservado);
            list.push({Id: idSeccion, Trenes: trenes});
        }
        const toSend = {
            topic: "numerador",
            payload: JSON.stringify(list)
        };
        this.broadcastClients(toSend);
        for (const fn of this.oyentes) fn();
    }
    sendAll() {
        this.send(Object.keys(this.secciones));
    }
    idDesconocido() {
        return "*"+this.contador++;
    }
    asignarTrenManual(idCV, idTren) {
        const cv = this.cvs[idCV];
        if (!cv) return;
        idCV = cv.Id;
        if (cv.Estado !== "Ocupado")
        {
            if (!cv.Cola) cv.Cola = [];
            cv.Cola.push({Id: idTren});
            return;
        }
        if (cv.Trenes.length === 1 && cv.Trenes[0].Id === idTren) return;
        this.borrarTrenManual(idTren);
        const idsAntiguos = new Set(cv.Trenes.map(t => t.Id));
        // Los trenes del CV pasan a ser uno solo: renombrarlos en todos los CVs consecutivos que ocupan
        const cvsRenombrados = this.cvsConsecutivosTren(idCV, idsAntiguos);
        let changed = new Set();
        // Anular las reservas de los trenes sustituidos
        for (const idAntiguo of idsAntiguos) {
            const tren2 = this.trenes[idAntiguo];
            if (!tren2) continue;
            for (const idSeccion of tren2.Reserva) {
                const sec = this.secciones[idSeccion];
                if (!sec) continue;
                if (sec.TrenReservado && sec.TrenReservado.Id === idAntiguo) {
                    sec.TrenReservado = undefined;
                    changed.add(idSeccion);
                }
            }
            tren2.Reserva = [];
        }
        for (const idCV2 of cvsRenombrados) {
            const cv2 = this.cvs[idCV2];
            if (idCV2 === idCV) {
                // Si solo había un tren, sigue siendo el mismo: conservar su sentido
                cv2.Trenes = [{Id: idTren, Sentido: cv2.Trenes.length === 1 ? cv2.Trenes[0].Sentido : undefined}];
            } else {
                let renombrado = false;
                cv2.Trenes = cv2.Trenes.filter(tren => {
                    if (!idsAntiguos.has(tren.Id)) return true;
                    // Si había varios trenes antiguos en el CV, dejar uno solo con el nuevo número
                    if (renombrado) return false;
                    tren.Id = idTren;
                    renombrado = true;
                    return true;
                });
            }
            for (const idSec of cv2.Secciones) changed.add(idSec);
        }
        for (const idAntiguo of idsAntiguos) {
            const tren2 = this.trenes[idAntiguo];
            if (!tren2) continue;
            tren2.Ocupado = tren2.Ocupado.filter(s => !cvsRenombrados.includes(s));
            if (tren2.Ocupado.length === 0) this.trenes[idAntiguo] = undefined;
        }
        this.trenes[idTren] = {Ocupado: [...cvsRenombrados], Reserva: []};
        for (const idCV2 of cvsRenombrados) {
            const cv2 = this.cvs[idCV2];
            for (const lado of ["Impar", "Par"]) {
                for (const sig of cv2.Conexiones[lado]) {
                    const sec = this.secciones[sig.Id];
                    if (!sec) continue;
                    changed = new Set([...changed, ...this.onCambioReservaSeccion(sig.Id)]);
                }
            }
        }
        this.send(changed);
    }
    // Devuelve el CV indicado y todos los CVs consecutivos a él que contienen alguno de los trenes
    cvsConsecutivosTren(idCV, idsTrenes) {
        const visitados = new Set([idCV]);
        const pendientes = [idCV];
        while (pendientes.length > 0) {
            const cv = this.cvs[pendientes.pop()];
            if (!cv) continue;
            for (const lado of ["Impar", "Par"]) {
                for (const conex of cv.Conexiones[lado]) {
                    if (visitados.has(conex.IdCV)) continue;
                    const cv2 = this.cvs[conex.IdCV];
                    if (!cv2 || !cv2.Trenes.some(t => idsTrenes.has(t.Id))) continue;
                    // Comprobar que la sección de conexión está ocupada y que desde ella se llega al CV actual
                    const sec2 = this.secciones[conex.Id];
                    if (!sec2 || sec2.Estado !== "Ocupado") continue;
                    const lado2 = conex.InvertirParidad ? oppLado(lado) : lado;
                    const vuelta = this.siguienteSeccion(conex.Id, oppLado(lado2), false);
                    if (!vuelta || !this.isSameSection(vuelta.Id, conex.IdPropio)) continue;
                    visitados.add(conex.IdCV);
                    pendientes.push(conex.IdCV);
                }
            }
        }
        return [...visitados];
    }
    borrarTrenManual(idTren) {
        const tren = this.trenes[idTren];
        if (!tren) return;
        const newId = this.idDesconocido();
        let changed = new Set();
        for (const idCV of tren.Ocupado) {
            const cv = this.cvs[idCV];
            if (!cv) continue;
            changed = new Set([...changed, ...cv.Secciones]);
            for (const trenCV of cv.Trenes) {
                if (trenCV.Id == idTren) trenCV.Id = newId;
            }
        }
        for (const idSeccion of tren.Reserva) {
            const sec = this.secciones[idSeccion];
            if (!sec) continue;
            if (sec.TrenReservado && sec.TrenReservado.Id === idTren) {
                sec.TrenReservado.Id = newId;
                changed.add(idSeccion);
            }
        }
        this.trenes[idTren] = undefined;
        this.trenes[newId] = tren;
        this.send(changed);
        return newId;
    }
    // Indica el lado en el que está reservada una sección, independientemente de si está reservada para un tren o libre
    seccionIsReservada(idSeccion) {
        const sec = this.secciones[idSeccion];
        if (!sec) return null;
        if (sec.Estado !== "Reservado") {
            sec.LadoReserva = null;
            return null;
        }
        let ladoReserva = null;
        const blq = this.bloqueos[sec.Bloqueo];
        if (blq) {
            ladoReserva = blq.Estado;
        } else {
            for (const lado of ["Impar", "Par"]) {
                let currentId = idSeccion;
                let currentLado = lado;
                while (currentId) {
                    const sec2 = this.secciones[currentId];
                    if (!sec2 || sec2.Estado !== "Reservado") break;
                    const sig = this.siguienteSeccion(currentId, currentLado, true);
                    if (!sig) break;
                    const cross = this.siguienteSeccion(sig.Id, sig.InvertirParidad ? currentLado : oppLado(currentLado), true);
                    if (!cross || !this.isSameSection(cross.Id, currentId)) break;
                    const pin = this.getPin(currentId, sig.Id, currentLado);
                    if (sec2.Señales) {
                        let stop = false;
                        for (const idSeñal of sec2.Señales[currentLado]) {
                            const señal = this.señales[idSeñal];
                            if (señal && señal.Abierta) {
                                stop = true;
                                if (sec.LadoReserva === oppLado(lado)) sec.LadoReserva = null;
                                break;
                            }
                        }
                        if (stop) break;
                        for (const [index,idSeñal] of sec2.Señales[oppLado(currentLado)].entries()) {
                            const señal = this.señales[idSeñal];
                            if (señal && señal.Abierta) {
                                ladoReserva = oppLado(lado);
                                stop = true;
                                break;
                            } else if (señal && pin === index) {
                                stop = true;
                            }
                        }
                        if (stop) break;
                    }
                    currentId = sig.Id;
                    currentLado = sig.InvertirParidad ? oppLado(currentLado) : currentLado;
                }
            }
            if (!ladoReserva) ladoReserva = sec.LadoReserva;
        }
        sec.LadoReserva = ladoReserva;
        return ladoReserva;
    }
    siguienteSeccion(idSeccion, lado, reserva) {
        const sec = this.secciones[idSeccion];
        if (!sec) return null;
        const sigs = sec.Conexiones[lado];
        let pin = 0;
        if (sec.Posición === "-" && (sec.Lado === lado || sec.Tipo === "Cruzamiento"))
            pin = 1;
        if (sigs && sigs.length > pin && pin >= 0) {
            return sigs[pin];
        }
        return null;
    }
    isSameSection(id1, id2) {
        const normalizedId1 = this.ids_normalizados_secciones[id1] ?? id1;
        const normalizedId2 = this.ids_normalizados_secciones[id2] ?? id2;
        return normalizedId1 === normalizedId2;
    }
    getPin(idSeccion, idSigSeccion, lado) {
        const sec = this.secciones[idSeccion];
        if (!sec) return -1;
        if (!idSigSeccion && sec.Conexiones[lado].length == 1) return 0;
        for (const [pin, conex] of sec.Conexiones[lado].entries()) {
            if (this.isSameSection(conex.Id, idSigSeccion)) return pin;
        }
        return -1;
    }
    onCambioEstadoSeñal(idSeñal, abierta) {
        const sig = this.señales[idSeñal];
        if (!sig) return;
        sig.Abierta = abierta;
        const sec = this.secciones[sig.Sección];
        this.send(this.onCambioReservaSeccion(sig.Sección))
    }
    onCambioReservaSeccion(idSeccion) {
        const sec = this.secciones[idSeccion];
        if (!sec) return [];
        const cv = this.cvs[this.getIdCV(idSeccion)];
        // Esperar a que se ocupe el CV para mantener reserva de tren
        if (cv && cv.Estado !== "Ocupado" && sec.Estado === "Ocupado") return [];
        let lado = this.seccionIsReservada(idSeccion);
        let changed = new Set();
        let tren = null;
        if (lado) {
            let sig = this.siguienteSeccion(idSeccion, oppLado(lado), true);
            if (!sig) return [];
            const sec2 = this.secciones[sig.Id];
            if (!sec2) return [];
            const cv2 = this.cvs[this.getIdCV(sig.Id)];
            if (cv2 && cv2.Estado === "Ocupado") {
                if (cv2.Trenes.length > 0) {
                    const ladoCV2 = sig.InvertirParidad ? oppLado(lado) : lado;
                    tren = ladoCV2 === "Impar" ? cv2.Trenes[0] : cv2.Trenes[cv2.Trenes.length-1];
                    tren = {Id: tren.Id, Sentido: lado};
                }
            } else if (sec2.Estado === "Reservado") {
                if (sec2.TrenReservado && this.seccionIsReservada(sig.Id) === (sig.InvertirParidad ? oppLado(lado) : lado)) {
                    tren = sec2.TrenReservado;
                    tren = {Id: tren.Id, Sentido: lado};
                }
            }
        }
        if (!sec.TrenReservado && !tren) return [];
        if (sec.TrenReservado && tren && sec.TrenReservado.Id === tren.Id) return [];
        if (sec.TrenReservado) {
            lado = sec.TrenReservado.Sentido;
            console.log(idSeccion+" reserva finalizada para "+sec.TrenReservado.Id);
            this.trenes[sec.TrenReservado.Id].Reserva = this.trenes[sec.TrenReservado.Id].Reserva.filter(function(s) { return s != idSeccion; });
            sec.TrenReservado = undefined;
        }
        if (tren) {
            sec.TrenReservado = tren;
            this.trenes[tren.Id].Reserva.push(idSeccion);
            console.log(idSeccion+" reservada para "+tren.Id);
        }
        for (const sig of sec.Conexiones[lado]) {
            changed = new Set([...changed, ...this.onCambioReservaSeccion(sig.Id)]);
        }
        changed.add(idSeccion);
        return changed;
    }
    onCambioBloqueo(idBloqueo, estado) {
        const blq = this.bloqueos[idBloqueo];
        if (!blq) return;
        const prevEstado = blq.Estado;
        if (estado === "Emisor") blq.Estado = blq.Lado;
        else if (estado === "Receptor") blq.Estado = oppLado(blq.Lado);
        else blq.Estado = estado;
        if (prevEstado === blq.Estado) return;
        let changed = new Set();
        for (const [id, sec] of Object.entries(this.secciones)) {
            if (sec.Bloqueo === idBloqueo && sec.Estado === "Reservado") {
                changed = new Set([...changed, ...this.onCambioReservaSeccion(id)])
            }
        }
        this.send([...changed]);
    }
    onCambioEstadoAguja(idAguja, estado, dir) {
        const sec = this.secciones[idAguja];
        if (!sec || sec.Tipo !== "Aguja") return;
        sec.Posición = dir;
        this.onCambioEstadoSeccion(idAguja, estado);
    }
    onCambioEstadoCruzamiento(idCruzamiento, estado, dir) {
        const sec = this.secciones[idCruzamiento];
        if (!sec || !sec.Tipo == "Cruzamiento") return;
        sec.Posición = dir;
        this.onCambioEstadoSeccion(idCruzamiento, estado);
    }
    onCambioEstadoCV(idCV, estado) {
        const cv = this.cvs[idCV];
        if (!cv) return;
        idCV = cv.Id;
        if (cv.Estado === estado) return;
        let changedCV = new Set();
        let idCola = null;
        if (estado === "Ocupado") {
            const prioridad = (tren) => {
                const sec = this.secciones[tren.Conexión.IdPropio];
                let pri = 0;
                if (sec.TrenReservado && sec.TrenReservado.Id === tren.Id) pri += 1;
                pri *= 2;
                // Comprobar que la sección propia (p. ej. una aguja) está orientada hacia la sección de la que viene el tren
                const sig = this.siguienteSeccion(tren.Conexión.IdPropio, oppLado(tren.Sentido), false);
                if (sig && this.isSameSection(sig.Id, tren.Conexión.Id)) pri += 1;
                pri *= 3;
                if (sec.LadoReserva && sec.LadoReserva === tren.Sentido)
                    pri += 2;
                else if (!sec.LadoReserva)
                    pri += 1;
                pri *= 3;
                if (tren.SentidoAnterior === tren.Sentido)
                    pri += 2;
                else if (!tren.SentidoAnterior)
                    pri += 1;
                return pri;
            }
            let candidatos = []
            for (let lado of ["Impar", "Par"]) {
                for (let sig of cv.Conexiones[lado]) {
                    const lado2 = sig.InvertirParidad ? oppLado(lado) : lado;
                    if (!this.isSameSection(this.siguienteSeccion(sig.Id, oppLado(lado2), false)?.Id, sig.IdPropio)) continue;
                    const sec2 = this.secciones[sig.Id];
                    if (!sec2 || sec2.Estado !== "Ocupado") continue;
                    const cv2 = this.cvs[sig.IdCV];
                    if (cv2 && cv2.Trenes.length > 0) {
                        const tren2 = lado2 === "Par" ? cv2.Trenes[0] : cv2.Trenes[cv2.Trenes.length-1];
                        candidatos.push({
                            Id: tren2.Id,
                            SentidoAnterior: sig.InvertirParidad ? oppLado(tren2.Sentido) : tren2.Sentido,
                            Sentido: oppLado(lado),
                            Conexión: sig,
                            Index: lado2 === "Par" ? 0 : cv2.Trenes.length-1,
                        });
                    }
                }
            }

            let tren = null;
            let maxPrioridad = -1;
            let varios = false;
            for (const candidato of candidatos) {
                const p = prioridad(candidato);
                if (p > maxPrioridad) {
                    maxPrioridad = p;
                    tren = candidato;
                    varios = false;
                } else if (p === maxPrioridad) {
                    varios = true;
                }
            }

            if (cv.Cola && cv.Cola.length > 0) {
                // El número en cola se asigna al final, renombrando al tren que entra en el CV.
                // Un tren vecino que se aleja sin reserva hacia este CV no es el que entra.
                idCola = cv.Cola.shift().Id;
                if (tren && tren.SentidoAnterior && tren.SentidoAnterior !== tren.Sentido) {
                    const reservado = this.secciones[tren.Conexión.IdPropio].TrenReservado;
                    if (!reservado || reservado.Id !== tren.Id) tren = null;
                }
            }
            if (!tren || varios || maxPrioridad < 0) {
                tren = {Id: this.idDesconocido()}
            }

            if (tren.Sentido === "Par") cv.Trenes.unshift(tren);
            else cv.Trenes.push(tren);
            if (!this.trenes[tren.Id]) this.trenes[tren.Id] = {Ocupado: [], Reserva: []};
            this.trenes[tren.Id].Ocupado.push(idCV);
            if (tren.Conexión) {
                const cv2 = this.cvs[tren.Conexión.IdCV];
                if (cv2.Trenes.length > 1) {
                    cv2.Trenes.splice(tren.Index, 1);
                    changedCV.add(tren.Conexión.IdCV);
                    this.trenes[tren.Id].Ocupado = this.trenes[tren.Id].Ocupado.filter(function(s) { return s != tren.Conexión.IdCV; });
                }
                tren.Conexión = undefined;
                tren.Index = undefined;
            }
            tren.SentidoAnterior = undefined;
            console.log("tren "+tren.Id+" en "+idCV);
            changedCV.add(idCV);
        } else if (estado !== "Ocupado") {
            const prevOcupado = cv.Trenes.length > 0;
            if (prevOcupado) changedCV.add(idCV);
            while (cv.Trenes.length > 0) {
                let ladoEliminar = null;
                let nuevoCV = null;
                let nuevoLado = null;
                let trenes = {Impar: cv.Trenes[0], Par: cv.Trenes[cv.Trenes.length-1]};
                // Si ya está en otra sección, simplemente eliminar
                for (const lado of ["Impar", "Par"]) {
                    for (let sig of cv.Conexiones[lado]) {
                        const cv2 = this.cvs[sig.IdCV];
                        if (!cv2 || cv2.Estado !== "Ocupado") continue;
                        if (cv2.Trenes.findIndex(t => t.Id == trenes.Impar.Id) >= 0) {
                            ladoEliminar = "Impar";
                            break;
                        }
                        if (cv2.Trenes.findIndex(t => t.Id == trenes.Par.Id) >= 0) {
                            ladoEliminar = "Par";
                            break;
                        }
                    }
                    if (ladoEliminar) break;
                }
                if (!ladoEliminar) {
                    // Comprobar sentido de circulación
                    for (const lado of ["Impar", "Par"]) {
                        for (const sig of cv.Conexiones[lado]) {
                            if (!this.isSameSection(this.siguienteSeccion(sig.IdPropio, lado, false)?.Id, sig.Id)) continue;
                            const cv2 = this.cvs[sig.IdCV];
                            if (!cv2 || cv2.Estado !== "Ocupado") continue;
                            const sec2 = this.secciones[sig.Id];
                            if (!sec2 || sec2.Estado !== "Ocupado") continue;
                            if (trenes[lado].Sentido === lado) {
                                ladoEliminar = lado;
                                nuevoLado = sig.InvertirParidad ? oppLado(lado) : lado;
                                nuevoCV = sig.IdCV;
                                break;
                            }
                        }
                        if (ladoEliminar) break;
                    }
                }
                if (!ladoEliminar) {
                    for (let lado of ["Impar", "Par"]) {
                        /*let sig = this.siguienteSeccion(idSeccion, lado, false);
                        if (!sig) continue;
                        const sec2 = this.secciones[sig.Id];
                        if (!sec2 || sec2.Estado !== "Ocupado") continue;*/
                        for (const sig of cv.Conexiones[lado]) {
                            if (!this.isSameSection(this.siguienteSeccion(sig.IdPropio, lado, false)?.Id, sig.Id)) continue;
                            const cv2 = this.cvs[sig.IdCV];
                            if (!cv2 || cv2.Estado !== "Ocupado") continue;
                            const sec2 = this.secciones[sig.Id];
                            if (!sec2 || sec2.Estado !== "Ocupado") continue;
                            nuevoLado = sig.InvertirParidad ? oppLado(lado) : lado;
                            nuevoCV = sig.IdCV;
                            ladoEliminar = lado;
                            break;
                        }
                        if (ladoEliminar) break;
                    }
                }
                if (!ladoEliminar) {
                    for (const tren of cv.Trenes) {
                        this.trenes[tren.Id].Ocupado = this.trenes[tren.Id].Ocupado.filter(function(s) { return s != idCV; });
                    }
                    cv.Trenes = [];
                    console.log(idCV+" libre de trenes");
                    break;
                }
                const tren = ladoEliminar === "Impar" ? cv.Trenes[0] : cv.Trenes[cv.Trenes.length-1];
                cv.Trenes.splice(ladoEliminar === "Impar" ? 0 : cv.Trenes.length-1, 1);
                this.trenes[tren.Id].Ocupado = this.trenes[tren.Id].Ocupado.filter(function(s) { return s != idCV; });
                if (nuevoCV) {
                    tren.Sentido = nuevoLado;
                    const cv2 = this.cvs[nuevoCV];
                    if (nuevoLado === "Impar") cv2.Trenes.push(tren);
                    else cv2.Trenes.unshift(tren);
                    this.trenes[tren.Id].Ocupado.push(nuevoCV);
                    changedCV.add(nuevoCV);
                    console.log("tren "+tren.Id+" de "+idCV+" a "+nuevoCV);
                } else {
                    console.log("tren "+tren.Id+" libera "+idCV);
                }
            }
        }
        cv.Estado = estado;
        let changed = new Set()
        for (const idSec of cv.Secciones) {
            changed = new Set([...changed, ...this.onCambioReservaSeccion(idSec)])
        }
        for (const idCV2 of changedCV) {
            const cv2 = this.cvs[idCV2];
            if (!cv2) continue;
            for (const idSec2 of cv2.Secciones) {
                changed.add(idSec2);
            }
        }

        for (const lado of ["Impar", "Par"]) {
            for (const sig of cv.Conexiones[lado]) {
                changed = new Set([...changed, ...this.onCambioReservaSeccion(sig.Id)]);
            }
        }

        this.send([...changed]);
        if (idCola !== null) this.asignarTrenManual(idCV, idCola);
    }
    onCambioEstadoSeccion(idSeccion, estado) {
        const sec = this.secciones[idSeccion];
        if (!sec) return;
        sec.Estado = estado;
        this.send(this.onCambioReservaSeccion(idSeccion));
    }
}
export default numerador
