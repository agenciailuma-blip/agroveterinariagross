import type { Conexion } from './JuegoTrivia'
import type { Pregunta, Resultado, TriviaPublica } from './trivia'

/*
  Una trivia de ejemplo y una conexión que no guarda nada: para la vista
  previa del sistema y para mirar la página en desarrollo sin la base.
*/

export const PREGUNTAS_DE_EJEMPLO: Pregunta[] = [
  {
    tipo: 'si_no',
    texto: '¿Los perros pueden comer chocolate?',
    correcta: 1,
    acierto: 'El chocolate tiene teobromina, que les hace mal aunque sea poquito.',
    error: 'El chocolate tiene teobromina, que les hace mal aunque sea poquito. ¡Mejor un snack para perros!',
  },
  {
    tipo: 'opciones',
    texto: '¿Qué porcentaje de sus envases se puede reciclar?',
    opciones: ['50 %', '75 %', '100 %'],
    correcta: 2,
    acierto: '¡Todos! Separalos limpios y secos.',
    error: 'Se pueden reciclar todos: separalos limpios y secos.',
  },
]

export const TRIVIA_DE_EJEMPLO: TriviaPublica = {
  slug: 'demo',
  estado: 'activa',
  titulo: '¡Jugá y ganá!',
  texto: 'Respondé unas preguntas sobre tu mascota y llevate un regalo.',
  final: 'cartas',
  premio: 'Muestra gratis',
  retiro: 'Mostrá esta pantalla en el stand de Gross.',
  imagen_cara: null,
  preguntas: PREGUNTAS_DE_EJEMPLO,
}

/** Responde como la base, sin guardar nada. */
export function conexionDePrueba(premio = 'Muestra gratis'): Conexion {
  return {
    consultar: async () => null,
    participar: async (): Promise<Resultado> => {
      await new Promise((r) => setTimeout(r, 600))
      return { codigo: 'GROSS-PRUE', premio, ya_participaste: false }
    },
  }
}
